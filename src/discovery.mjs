import { playbackSourceView, isRecommendationSource } from './playback-source.mjs';
import { musicAccount } from './music-account.mjs';
// A bounded background discovery cache. Selection never waits for network I/O.
import { trackId, normalizeTrack, UNAVAILABLE_BACKOFF_MS } from './contracts.mjs';
import { collectDiscovery } from './providers/coordinator.mjs';
import {selectRecommendationSeeds} from './recommendation.mjs';
import { randomUUID, createHash } from 'node:crypto';
import {APPROVED_POOL_KEY,approvedPlaybackTracks,readDiscoveryFilter} from './approved-pool.mjs';
import {SUPPLY_POLICY,REVIEW_KEY} from './recommendation-supply.mjs';
export const DISCOVERY_PARAMETERS = Object.freeze({ limit: 40, capacity: 200, ttlMs: 6 * 60 * 60_000,
  lowWater: 10, intervalMs: 30 * 60_000, manualIntervalMs: 60_000, retryMs: 5 * 60_000,
  // 低可播率平台（如免费 QQ）常被预检过滤掉大半候选：最多轮换三轮种子，
  // 拿到 lowYield 首可播候选就提前停止，每轮仍受同一批预检上限约束。
  refillRounds: 3, lowYield: 12 });
export function createDiscoveryCache({ registry, store = null, now = () => Date.now(), onLog = () => {}, parameters = DISCOVERY_PARAMETERS } = {}) {
  let enabled = false, entries = [], lastAttemptAt = null, lastSuccessAt = null, nextAttemptAt = 0;
  let state = 'disabled', reason = null, generation = 0, inflight = null, controller = null;
  let owner = null, candidateRevision = randomUUID();
  let seedOffset=0,failureUntil=0,activeSeed=null;
  const listeners = new Set();
  const normalize = track => {
    try {
      const basic = normalizeTrack(track);
      const origin = track.discovery ?? {};
      return { ...basic, discovery: {
        source: isRecommendationSource(origin.source, basic.provider) ? origin.source : 'platform_recommendation',
        seedTrackKey: typeof origin.seedTrackKey === 'string' && /^[\w:.-]{1,100}$/.test(origin.seedTrackKey) ? origin.seedTrackKey : null,
        seedTrackKeys:Array.isArray(origin.seedTrackKeys)?[...new Set(origin.seedTrackKeys.filter(k=>typeof k==='string'&&/^[\w:.-]{1,100}$/.test(k)))].slice(0,3):[],
        fetchedAt: Number.isFinite(origin.fetchedAt) ? origin.fetchedAt : now(),
        expiresAt: Math.min(Number.isFinite(origin.expiresAt) ? origin.expiresAt : now() + parameters.ttlMs, now() + parameters.ttlMs),
      } };
    } catch { return null; }
  };
  const accountKey = (active = musicAccount(store)) => {
    if (active) return active.provider ? `source-v3:${JSON.stringify([active.provider, active.accountId])}` : 'source-v3:logged-out';
    const source = playbackSourceView(store, active);
    const account = registry.getAccount?.(source.provider) ?? registry.providers[source.provider]?.getAccount() ?? { status: 'unavailable' };
    return `source-v2:${source.provider}:${source.revision}:${account.status}:${account.accountId ?? ''}`;
  };
  const notify = () => listeners.forEach(fn => { try { fn(); } catch { /* UI is optional. */ } });
  const persist = () => store?.setSetting('discovery_cache_v1', { owner, entries, lastSuccessAt, lastAttemptAt, nextAttemptAt, candidateRevision,seedOffset,failureUntil });
  const readSaved = () => {
    const saved = store?.getSetting('discovery_cache_v1');
    if (saved?.owner !== owner || !Array.isArray(saved.entries)) return;
    candidateRevision = saved.candidateRevision ?? candidateRevision;
    entries = saved.entries.slice(0, parameters.capacity).map(normalize).filter(Boolean);
    lastSuccessAt = saved.lastSuccessAt ?? null;
    lastAttemptAt = Number.isFinite(saved.lastAttemptAt) ? saved.lastAttemptAt : null;
    nextAttemptAt = Number.isFinite(saved.nextAttemptAt) ? saved.nextAttemptAt : 0;
    seedOffset = Number.isSafeInteger(saved.seedOffset) && saved.seedOffset >= 0 ? saved.seedOffset : 0;
    failureUntil = Number.isFinite(saved.failureUntil) ? saved.failureUntil : 0;
  };
  const accountReady = (active = musicAccount(store)) => {
    if (!active) return true;
    if (!active.provider) return false;
    const account = registry.getAccount?.(active.provider) ?? registry.providers[active.provider]?.getAccount();
    return account?.status === 'authorized' && account.accountId === active.accountId;
  };
  const synchronizeAccount = (active = musicAccount(store)) => {
    const key = accountKey(active);
    if (key === owner) return;
    owner = key; generation++; candidateRevision = randomUUID(); controller?.abort(); entries = []; lastSuccessAt = null;
    lastAttemptAt = null; nextAttemptAt = 0; seedOffset=0;failureUntil=0;activeSeed=null;reason = null; state = enabled ? 'idle' : 'disabled';
    if (active) {
      inflight = null;
      controller = null;
      readSaved();
      if (enabled && entries.length) state = 'ready';
      return;
    }
    try { store?.removeSetting?.('discovery_filter_v1');store?.removeSetting?.(APPROVED_POOL_KEY);store?.removeSetting?.(REVIEW_KEY); } catch { /* a lost filter result is the safe direction */ }
    persist(); notify();
  };
  owner = accountKey();
  readSaved();
  const candidates = (at, unavailable) => entries.filter(track =>
    Number.isFinite(track.discovery?.expiresAt) && track.discovery.expiresAt > at && !unavailable.has(trackId(track)));
  const usable = (tracks = candidates(now(), store?.unavailableKeys(now()) ?? new Set())) => {
    if (!store || !tracks.length) return tracks;
    const familiar = store.familiarKeys(tracks, { requireStoredLike: false });
    return tracks.filter(track => !familiar.has(trackId(track)));
  };
  /** LLM 筛选结果按 trackKey 戳到候选上；结果随缓存清理一并失效。 */
  const stamped = (tracks, filter = readDiscoveryFilter(store)) => {
    const picks = filter?.picks;
    if (!Array.isArray(picks) || !picks.length) return tracks;
    const ranked = new Map(picks.filter(p => p && typeof p.trackKey === 'string').map(p => [p.trackKey, p]));
    if (!ranked.size) return tracks;
    return tracks.map(track => {
      const pick = ranked.get(trackId(track));
      if (!pick) return track;
      return { ...track, discovery: { ...track.discovery, llmRank: Number.isSafeInteger(pick.rank) ? pick.rank : null, llmReason: typeof pick.reason === 'string' ? pick.reason : '',
        ...(typeof filter.callId === 'string' && /^[\w-]{1,100}$/.test(filter.callId) ? {modelCallId: filter.callId} : {}) } };
    });
  };
  const status = view => {
    const tracks = view.ready ? stamped(usable(view.valid()), view.filter()) : [];
    const picked = tracks.filter(track => Number.isSafeInteger(track.discovery?.llmRank)).length;
    return { state: !enabled ? 'disabled' : inflight ? 'refreshing' : state === 'ready' && !tracks.length ? 'empty' : state,
      count: enabled ? tracks.length : 0, cached: tracks.length, lastAttemptAt, lastSuccessAt, nextAttemptAt,
      reason, sources: [...new Set(tracks.map(t => t.discovery?.source).filter(Boolean))], refreshing: Boolean(inflight),
      picked, candidateRevision, candidateOwner:view.candidateOwner,
      candidateCount: view.candidates().length, filtering: view.filtering(),
      ...(activeSeed ? { seedTrack: activeSeed } : {}) };
  };
  const recommendations = view => {
    const filter = view.filter();
    if (filter?.source !== 'llm-discovery-filter') return [];
    const source = filter.candidateRevision === candidateRevision ? view.valid()
      : filter.candidateOwner === view.candidateOwner && Array.isArray(filter.tracks)
        ? filter.tracks.filter(t => t.discovery?.expiresAt > view.at && !view.unavailable().has(trackId(t))) : [];
    return stamped(source, filter).filter(track => Number.isSafeInteger(track.discovery?.llmRank)&&track.discovery.llmRank>0)
      .sort((a,b) => a.discovery.llmRank - b.discovery.llmRank);
  };
  const replenishAt = () => Math.max(failureUntil, lastAttemptAt === null ? 0 : lastAttemptAt + SUPPLY_POLICY.refreshMs);

  // One synchronous projection only. Never retain this view across an await,
  // account transition or write. A heartbeat does not need the UI projection.
  const read = () => {
    const active = musicAccount(store);
    synchronizeAccount(active);
    const at = now(), ready = accountReady(active);
    const candidateOwner = createHash('sha256').update(owner ?? '').digest('hex');
    let unavailable, valid, approved, filtering, filter;
    const view = {
      at, ready, candidateOwner, source: playbackSourceView(store, active),
      canReplenish: ready && enabled && !inflight && at >= replenishAt(),
      filtering: () => filtering ??= Boolean(store?.db.prepare(
        "SELECT 1 FROM music_model_calls WHERE status IN ('reserved','running') AND purpose='discovery-filter'").get()),
      filter: () => {
        if (filter === undefined) filter = readDiscoveryFilter(store);
        return filter;
      },
      unavailable: () => unavailable ??= store?.unavailableKeys(at) ?? new Set(),
      valid: () => valid ??= candidates(at, view.unavailable()),
      candidates: () => enabled && ready ? view.valid() : [],
      approved: () => approved ??= enabled && ready && store
        ? approvedPlaybackTracks(store, candidateOwner, at, { unavailable: view.unavailable(), readFilter: view.filter }) : [],
      recommendations: () => enabled && ready ? recommendations(view) : [],
      status: () => status(view),
    };
    return view;
  };
  const refresh = ({ manual = false, signal = null, replenish = false, seedTrack = null } = {}) => {
    synchronizeAccount();
    if (!enabled) return Promise.resolve({ tracks: [], attempts: [], reason: 'discovery-disabled' });
    if (!accountReady()) return Promise.resolve({ tracks: [], attempts: [], reason: 'login-required' });
    let requestedSeed = null;
    if (seedTrack) {
      try { requestedSeed = normalizeTrack(seedTrack); }
      catch { return Promise.resolve({ tracks: usable(), attempts: [], reason: 'invalid-seed' }); }
      if (requestedSeed.provider !== playbackSourceView(store).provider) {
        return Promise.resolve({ tracks: usable(), attempts: [], reason: 'seed-provider-mismatch' });
      }
    }
    if (inflight) return inflight;
    const earliest = manual && lastAttemptAt !== null ? lastAttemptAt + parameters.manualIntervalMs
      :replenish?replenishAt():nextAttemptAt;
    if (now() < earliest) return Promise.resolve({ tracks: usable(), attempts: [], reason: 'refresh-budget' });
    const key = owner, version = generation;
    controller = new AbortController();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    lastAttemptAt = now(); nextAttemptAt = now() + parameters.intervalMs; state = 'refreshing'; reason = null;
    persist();
    const work = Promise.resolve().then(async () => {
      const provider = playbackSourceView(store).provider;
      const previous = entries;
      const knownPrevious = new Set(previous.filter(t => t.discovery?.expiresAt > now()).map(trackId));
      const collected = new Map();
      let currentSeedOffset = seedOffset;
      let attempts = [];
      let lastResultReason = null;
      let succeeded = false;
      let probeRemoved = 0;
      let probeIncomplete = false;
      let lastSeedSignature = null;
      const maxRounds = Math.max(1, parameters.refillRounds ?? 3);
      for (let round = 0; round < maxRounds; round++) {
        const usingRequestedSeed = round === 0 && Boolean(requestedSeed);
        const seeds = usingRequestedSeed ? [requestedSeed] : selectRecommendationSeeds({ store, provider, now: now(), offset: currentSeedOffset });
        const seedSignature = seeds.map(trackId).join('|');
        if (round > 0 && (!seeds.length || seedSignature === lastSeedSignature)) break;
        lastSeedSignature = seedSignature;
        const result = await collectDiscovery({ registry, limit: parameters.limit, signal: combined, seeds, providers: [provider] });
        if (combined.aborted || generation !== version || accountKey() !== key || !enabled) return { tracks: [], attempts: [], reason: 'cancelled' };
        attempts = result.attempts;
        lastResultReason = result.reason ?? null;
        if (!result.attempts.some(a => a.ok)) break;
        succeeded = true;
        if (!usingRequestedSeed) currentSeedOffset = (currentSeedOffset + seeds.length) % 1_000_000;
        const unavailable = store?.unavailableKeys?.(now()) ?? new Set();
        const normalized = result.tracks.map(normalize).filter(Boolean).filter(track => !unavailable.has(trackId(track)));
        const unchecked = normalized.filter(track => {
          const id = trackId(track);
          return !knownPrevious.has(id) && !collected.has(id);
        });
        let accepted = unchecked;
        let rejectedCount = 0;
        if (unchecked.length && typeof registry.checkPlayability === 'function') {
          try {
            const probe = await registry.checkPlayability(provider, unchecked, { signal: combined });
            if (combined.aborted || generation !== version || accountKey() !== key || !enabled) return { tracks: [], attempts: [], reason: 'cancelled' };
            if (probe?.skipped !== true) {
              const playable = new Set(probe?.playable ?? []);
              const unplayable = new Set(probe?.unplayable ?? []);
              const rejected = unchecked.filter(track => unplayable.has(trackId(track)));
              const expiresAt = now() + UNAVAILABLE_BACKOFF_MS.media_unavailable;
              for (const track of rejected) {
                store?.markUnavailable?.(track, 'media_unavailable', expiresAt);
              }
              accepted = unchecked.filter(track => playable.has(trackId(track)) && !unplayable.has(trackId(track)));
              rejectedCount = rejected.length;
              probeRemoved += rejectedCount;
              const unknown = unchecked.length - accepted.length - rejectedCount;
              probeIncomplete = unknown > 0;
              onLog({ type: 'discovery-playability', provider, checked: unchecked.length - unknown,
                playable: accepted.length, unplayable: rejectedCount, unknown });
            }
          } catch (error) {
            if (combined.aborted || error?.code === 'cancelled' || generation !== version || accountKey() !== key || !enabled) {
              return { tracks: [], attempts: [], reason: 'cancelled' };
            }
            if (error?.code === 'login_required') {
              succeeded = false;
              attempts = [{ provider, count: 0, ok: false, code: 'login_required', reason: error.message }];
              lastResultReason = error.message;
              break;
            }
            accepted = [];
            probeIncomplete = true;
            onLog({ type: 'discovery-playability-error', provider, code: error?.code ?? 'provider_failure' });
          }
        }
        for (const track of accepted) collected.set(trackId(track), track);
        if (probeIncomplete || rejectedCount === 0 || collected.size >= (parameters.lowYield ?? 12)) break;
      }
      let available;
      if (succeeded) {
        const seen = new Set();
        const identity = tracks => JSON.stringify(tracks.map(t => [trackId(t), t.title, t.artist, t.discovery?.seedTrackKey]).sort((a, b) => a[0].localeCompare(b[0])));
        entries = [...collected.values(), ...previous.filter(t => t.discovery.expiresAt > now())].filter(track => {
          const id = trackId(track); if (seen.has(id)) return false; seen.add(id); return true;
        }).slice(0, parameters.capacity);
        if (identity(previous) !== identity(entries)) candidateRevision = randomUUID();
        available = usable();
        const hasUsable = available.length > 0;
        if (probeIncomplete) {
          nextAttemptAt = failureUntil = now() + parameters.retryMs;
          state = hasUsable ? 'ready' : 'error';
          reason = lastResultReason = 'refresh-failed';
        } else {
          seedOffset = currentSeedOffset; failureUntil = 0;
          activeSeed = requestedSeed ? { provider: requestedSeed.provider, providerTrackId: requestedSeed.providerTrackId,
            title: requestedSeed.title, artist: requestedSeed.artist ?? null, at: now() } : null;
          lastSuccessAt = now(); state = hasUsable ? 'ready' : 'empty';
          reason = hasUsable ? null : probeRemoved > 0 ? 'no-playable-candidates' : 'no-unfamiliar-candidates';
        }
        persist();
      } else {
        const signedIn = registry.getAccount(provider).status === 'authorized';
        const unavailable = attempts.every(a => ['provider_unavailable', 'capability_unavailable', 'login_required'].includes(a.code));
        available = usable();
        state = available.length ? 'ready' : !signedIn ? 'login_required' : unavailable ? 'unavailable' : 'error';
        reason = !signedIn ? 'login-required' : unavailable ? 'recommendation-unavailable' : 'refresh-failed';
        nextAttemptAt = now() + parameters.retryMs;
        failureUntil = nextAttemptAt;
        persist();
      }
      onLog({ type: 'discovery', count: available.length, status: state });
      return { attempts, tracks: stamped(available), reason: lastResultReason };
    }).catch(error => {
      if (!combined.aborted && generation === version && enabled) { state = usable().length ? 'ready' : 'error'; reason = 'refresh-failed'; nextAttemptAt = now() + parameters.retryMs;failureUntil=nextAttemptAt; persist(); }
      onLog({ type: 'discovery-error', code: error.code ?? 'provider_failure' });
      return { tracks: combined.aborted ? [] : usable(), attempts: [], reason: combined.aborted ? 'cancelled' : 'refresh-failed' };
    }).finally(() => {
      if (inflight === work) {
        inflight = null;
        controller = null;
        if (enabled && generation === version && state === 'refreshing') state = usable().length ? 'ready' : 'idle';
      }
      notify();
    });
    inflight = work; notify();
    return work;
  };
  return {
    tracks() { synchronizeAccount(); return enabled && accountReady() ? stamped(usable()) : []; },
    read, status: () => read().status(), refresh,
    /**
     * 显式用户回退（手动开始／下一首）专用的平台发现候选：只含未过期、
     * 未标记不可播、未导入／未有效听过／未喜欢且未被判定减少推荐的条目。
     * 预检能力可用的平台在缓存时已剔除拿不到完整音源的歌曲；自动续播不使用。
     */
    fallbackTracks() { synchronizeAccount(); return enabled && accountReady() ? stamped(usable()) : []; },
    candidates: () => read().candidates(),
    recommendations: () => read().recommendations(),
    playbackRecommendations: () => read().approved(),
    setEnabled(value) {
      if (enabled === Boolean(value)) return;
      enabled = Boolean(value); generation++;
      if (!enabled) { controller?.abort(); state = 'disabled'; }
      else { state = usable().length ? 'ready' : 'idle'; }
      notify();
    },
    tick({replenish=null}={}) {
      synchronizeAccount();
      if (!accountReady()) return;
      if(replenish!==null){if(enabled&&!inflight&&replenish)void refresh({replenish:true});return;}
      if (enabled && !inflight && now() >= nextAttemptAt && (usable().length < parameters.lowWater || entries.some(t => t.discovery.expiresAt <= now()))) void refresh();
    },
    cancel() { generation++; controller?.abort(); controller = null; inflight = null; },
    clear() { generation++; candidateRevision = randomUUID(); controller?.abort(); entries = []; lastSuccessAt = null;lastAttemptAt=null;nextAttemptAt = 0;seedOffset=0;failureUntil=0;activeSeed=null; state = enabled ? 'idle' : 'disabled';
      try { store?.removeSetting?.('discovery_filter_v1');store?.removeSetting?.(APPROVED_POOL_KEY);store?.removeSetting?.(REVIEW_KEY); } catch { /* nothing to keep */ }
      persist(); notify(); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    close() { generation++; enabled = false; controller?.abort(); listeners.clear(); },
  };
}
