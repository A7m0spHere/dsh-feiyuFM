import { sourceNames, EXPRESSION_LABELS } from './shared.mjs';
import { playbackControls, recommendationFeedback } from './presentation.mjs';
import { GUIDE_KEY, storedGuideStatus, firstUseDecision } from './guide.mjs';
const WIDGET_VISIBLE_KEY = 'fishfm.widget.visible.v1';
const WIDGET_POSITION_KEY = 'fishfm.widget.position.v2';
const MOTION_KEY = 'fishfm.motion.v1';
const PLAYBACK_EFFECTS_KEY = 'fishfm.playback.effects.v1';
const SPECTRUM_VISIBLE_KEY = 'fishfm.spectrum.visible.v1';
const SETTINGS_LAYOUT_KEY = 'fishfm.settings.layout.v1';
const LYRIC_RETRY_DELAYS = [600, 1500];

function isLyric503(error) {
  // Providers report structured failures. DSH's HTTP bridge throws an Error
  // before any RPC envelope exists, with the route and status in its message.
  if (error?.code === 'provider_failure') {
    const { httpStatus, platformCode } = error.details ?? {};
    return httpStatus === 503 || ((httpStatus == null || httpStatus === 200) && platformCode === 503);
  }
  if (error?.code) return false;
  return error?.status === 503 || error?.statusCode === 503
    || error?.message === 'transport failure for /api/fishfm/lyrics: HTTP 503';
}

const DEFAULT_SETTINGS_ORDER = ['modes', 'library', 'model', 'network', 'interface', 'widget'];
const WIDE_SETTINGS_TILES = new Set(['library', 'interface']);
const normalizeSettingsLayout = raw => {
  const seen = new Set();
  const order = [];
  if (Array.isArray(raw?.order)) {
    for (const id of raw.order) {
      if (DEFAULT_SETTINGS_ORDER.includes(id) && !seen.has(id)) { seen.add(id); order.push(id); }
    }
  }
  for (const id of DEFAULT_SETTINGS_ORDER) {
    if (!seen.has(id)) { seen.add(id); order.push(id); }
  }
  const sizes = {};
  const legacyPreferencesExpanded = raw?.sizes?.preferences === 'standard' || raw?.sizes?.preferences === 'wide';
  for (const id of DEFAULT_SETTINGS_ORDER) {
    const candidate = id === 'modes' && (!raw?.sizes?.modes || raw?.sizes?.modes === 'compact') && legacyPreferencesExpanded
      ? 'standard' : raw?.sizes?.[id];
    sizes[id] = candidate === 'wide' ? (WIDE_SETTINGS_TILES.has(id) ? 'wide' : 'standard')
      : candidate === 'standard' ? 'standard' : 'compact';
  }
  return { order, sizes, autoFill: raw?.autoFill !== false };
};
const readPreference = (key, fallback) => {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch { return fallback; }
};
const writePreference = (key, value) => {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage can be disabled */ }
};

// RPC returns new objects even for a paused, unchanged player. Compare only
// polled JSON values: platform authorization and expiring picks can change
// independently of the playback revision.
function sameProjection(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && sameProjection(a[key], b[key]));
}

export function createController(connection, { onPlaybackTrace = null } = {}) {
  // Bounded, in-memory timings contain identifiers only, never titles or media
  // handles. A diagnostic reader can correlate RPC and host stages without
  // adding a request to the user action or the ordinary poll.
  const playbackTrace = [];
  const initializationTrace = [];
  const initializationDiagnostic = (phase, code, started) => {
    initializationTrace.push({ phase, code: /^[\w:.-]{1,100}$/.test(String(code ?? '')) ? code : null,
      durationMs: Math.round((globalThis.performance?.now?.() ?? Date.now()) - started) });
    if (initializationTrace.length > 60) initializationTrace.shift();
  };
  const traceSession = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let traceSerial = 0;
  const traceInstances = new Map();
  const trace = (phase, detail = {}) => {
    const entry = { phase, at: Date.now(), monotonicMs: globalThis.performance?.now?.() ?? Date.now(), ...detail };
    playbackTrace.push(entry);
    if (playbackTrace.length > 200) playbackTrace.shift();
    try { onPlaybackTrace?.({ ...entry }); } catch { /* Diagnostics cannot interrupt playback. */ }
  };
  let state = {
    snapshot: null, platforms: {}, initializationState: 'idle', platformError: '', busy: false, transportPending: null, platformBusy: false, connected: false, error: '', notice: '', recommendationChoice: '',
    libraryBusy: false, libraryError: '', libraryQuery: '', libraryReady: false,
    guideStatus: storedGuideStatus(readPreference(GUIDE_KEY, null)), guideVisible: false, guideStage: null,
    expression: null, expressionBusy: false, expressionError: '', expressionNotice: '',
    networkProxy: null, networkProxyBusy: false, networkProxyError: '', networkProxyNotice: '',
    volumePending: null, volumeError: '',
    feedbackPage: null, feedbackListBusy: false, feedbackClearBusy: false, feedbackError: '', feedbackNotice: '',
    platformStates: {},
    login: null, imported: null, importAttempts: [], library: { total: 0, tracks: [] },
    profileState: 'idle', profileError: '',
    widgetVisible: readPreference(WIDGET_VISIBLE_KEY, true) !== false,
    widgetPosition: readPreference(WIDGET_POSITION_KEY, readPreference('fishfm.widget.position.v1', null)),
    settingsRequested: false,
    playbackEffects: readPreference(PLAYBACK_EFFECTS_KEY, false) === true,
    spectrumVisible: readPreference(SPECTRUM_VISIBLE_KEY, true) !== false,
    motion: ['full', 'reduced', 'off'].includes(readPreference(MOTION_KEY, 'full')) ? readPreference(MOTION_KEY, 'full') : 'full',
    settingsLayout: normalizeSettingsLayout(readPreference(SETTINGS_LAYOUT_KEY, null)),
  };
  let epoch = 0, playbackEpoch = 0, libraryEpoch = 0, platformEpoch = 0, timer, playbackTimer, seedNoticeTimer, read, transportWrite, settingsWrite, libraryRead,summaryWrite,expressionWrite, disposed = false;
  let networkProxyEpoch = 0, networkProxyRead = null, networkProxyWrite = null;
  let volumeWrite = null, volumeQueued = null, volumeRemembered = 0.35;
  const writes = new Set();
  const platformWrites = new Map();
  const transportCommands = new Set(['pause', 'resume', 'next', 'previous', 'seek', 'requestTrack', 'stopForToday']);
  let libraryOptions = { query: '', offset: 0, limit: 12 };
  let librarySuspended = false, searchRevision;
  let feedbackOptions = { query: '', filter: 'all', offset: 0, limit: 12 };
  let feedbackOpen = false, feedbackEpoch = 0, feedbackRead, feedbackWrite, feedbackRetry;
  let feedbackRevision = -1, feedbackRequestedRevision = -1, feedbackRefreshQueued = false;
  // The profile (insights/persona) is not part of the first console frame. It is
  // requested once a profile-bearing tab is visible and refreshed only when
  // playback or taste invalidates it, never on the 2.2s light poll.
  let profileWanted = false, profileRead = null, profileEpoch = 0, profileRefreshQueued = false, profileDirty = false, profileTimer;
  const listeners = new Set();
  const visibilityListeners = new Set();
  const lyricReaders = new Set();
  const emit = (patch) => { if (!disposed) {
    const account = patch.snapshot?.musicAccount ?? state.snapshot?.musicAccount;
    const accountChanged = patch.snapshot?.musicAccount && state.snapshot?.musicAccount
      && account.revision !== state.snapshot.musicAccount.revision;
    if (accountChanged) {
      ++libraryEpoch; libraryRead?.abort(); libraryRead = null;
      ++profileEpoch; profileRead?.abort(); profileRead = null;
      ++feedbackEpoch; feedbackRead?.abort(); feedbackRead = null;
      feedbackWrite?.abort(); feedbackWrite = null;
      feedbackOpen = false;
      feedbackOptions = { query: '', filter: 'all', offset: 0, limit: 12 };
      feedbackRetry = null; feedbackRevision = -1; feedbackRequestedRevision = -1;
      libraryOptions = { query: '', offset: 0, limit: 12 };
      patch = { ...patch, platforms: patch.platforms ?? {}, platformStates: {}, login: null, imported: null, playlists: null, importAttempts: [],
        libraryQuery: '', libraryBusy: false, libraryError: '', libraryReady: false,
        insights: null, persona: null, profileState: 'idle', profileError: '', feedbackPage: null, feedbackListBusy: false,
        feedbackClearBusy: false, feedbackError: '', feedbackNotice: '', summaryNotice: '', summaryError: '' };
    }
    if (patch.library && ((account && patch.library.accountRevision !== account.revision)
      || (accountChanged && (patch.library.query || patch.library.offset)))) {
      patch = { ...patch }; delete patch.library;
    }
    if (patch.library && Number.isSafeInteger(patch.library.total) && patch.library.total >= 0) {
      patch.libraryReady = !librarySuspended;
      if (patch.library.offset !== undefined) libraryOptions = { ...libraryOptions, offset: patch.library.offset };
    }
    if (accountChanged && !patch.library) patch.library = { total: 0, tracks: [], accountRevision: account.revision };
    if (patch.insights?.feedback) {
      patch = { ...patch, insights: { ...patch.insights } };
      let feedback = patch.insights.feedback;
      if (Number.isSafeInteger(feedback.revision)) {
        if (feedback.revision < feedbackRevision) feedback = state.insights?.feedback ?? feedback;
        else feedbackRevision = feedback.revision;
      }
      const instance = (patch.snapshot ?? state.snapshot)?.current?.playInstanceId ?? null;
      if (feedback.playInstanceId !== undefined && feedback.playInstanceId !== instance) {
        feedback = { ...feedback, playInstanceId: instance,
          current: state.insights?.feedback?.playInstanceId === instance ? state.insights.feedback.current : 0 };
      }
      patch.insights.feedback = feedback;
    }
    if (Object.hasOwn(patch,'expression') || patch.insights?.expression) {
      const value=patch.expression??patch.insights?.expression;
      patch={...patch};delete patch.expression;
      if(value?.version===1&&Object.hasOwn(EXPRESSION_LABELS,value.style)&&Number.isSafeInteger(value.revision)&&value.revision>=0
        &&(!state.expression||value.revision>=state.expression.revision))patch.expression=value;
    }
    if(patch.persona?.generatedAt<state.persona?.generatedAt){patch={...patch};delete patch.persona;}
    if (patch.persona && patch.persona !== state.persona) patch.personaReceivedAt = Date.now();
    if(patch.error==='')patch={...patch,errorCode:null};
    const previous = state.snapshot;
    // Midnight can change the stop-for-today banner without a new Core revision.
    if (patch.snapshot) patch.blockedToday = patch.snapshot.blockUntil > Date.now();
    const candidate = { ...state, ...patch };
    if (candidate.guideStatus === 'pending') {
      const decision = firstUseDecision(candidate);
      if (decision !== 'wait') {
        const status = decision === 'new' ? 'started' : 'existing';
        writePreference(GUIDE_KEY, { version: 1, status });
        patch = { ...patch, guideStatus: status, guideVisible: decision === 'new' };
      }
    }
    if (Object.keys(patch).some(key => patch[key] !== state[key])) {
      const next = { ...state, ...patch };
      const visibilityChanged = next.widgetVisible !== state.widgetVisible || next.spectrumVisible !== state.spectrumVisible;
      state = next;
      listeners.forEach(fn => fn());
      if (visibilityChanged) visibilityListeners.forEach(fn => fn());
    }
    if (accountChanged) {
      const revision = account.revision;
      Promise.resolve().then(() => {
        if (disposed || state.snapshot?.musicAccount?.revision !== revision) return;
        if (account.provider && !libraryRead && !state.libraryReady) void controllerApi.queryLibrary();
        if (profileWanted && !profileRead) void loadProfile();
      });
    }
    if (patch.snapshot?.current) {
      const current = patch.snapshot.current;
      const detail = { traceId: traceInstances.get(current.playInstanceId) ?? null, playInstanceId: current.playInstanceId, version: patch.snapshot.commandVersion };
      if (current.playInstanceId !== previous?.current?.playInstanceId) trace('ui-current', detail);
      if (patch.snapshot.status === 'playing' && (previous?.status !== 'playing'
        || current.playInstanceId !== previous?.current?.playInstanceId)) trace('ui-playing', detail);
    }
    if (feedbackOpen && state.insights?.feedback?.managementVersion === 1 && !state.feedbackListBusy
      && !state.feedbackClearBusy && feedbackRequestedRevision < feedbackRevision && !feedbackRefreshQueued) {
      feedbackRefreshQueued = true;
      Promise.resolve().then(() => { feedbackRefreshQueued = false;
        if (!disposed && feedbackOpen && !state.feedbackListBusy && !state.feedbackClearBusy) void queryFeedback(); });
    }
  } };
  const syncPlaybackEffects = event => {
    if (event.key !== PLAYBACK_EFFECTS_KEY && event.key !== null) return;
    try { if (event.storageArea !== window.localStorage) return; } catch { return; }
    const value = readPreference(PLAYBACK_EFFECTS_KEY, false) === true;
    if (value !== state.playbackEffects) emit({ playbackEffects: value });
  };
  window.addEventListener?.('storage', syncPlaybackEffects);
  const syncGuidePreference = event => {
    if (event.key !== GUIDE_KEY && event.key !== null) return;
    try { if (event.storageArea !== window.localStorage) return; } catch { return; }
    const status = storedGuideStatus(readPreference(GUIDE_KEY, null));
    emit({ guideStatus: status, guideVisible: false, guideStage: null });
  };
  window.addEventListener?.('storage', syncGuidePreference);
  const syncSettingsLayout = event => {
    if (event.key !== SETTINGS_LAYOUT_KEY && event.key !== null) return;
    try { if (event.storageArea !== window.localStorage) return; } catch { return; }
    emit({ settingsLayout: normalizeSettingsLayout(readPreference(SETTINGS_LAYOUT_KEY, null)) });
  };
  window.addEventListener?.('storage', syncSettingsLayout);
  function suspendPolling() {
    clearTimeout(playbackTimer);
    ++epoch; read?.abort(); read = null;
    // Retain the page for validation, but neither manual start nor a row
    // may play it until the next visible poll confirms the library.
    librarySuspended = true;
    if (state.libraryReady) emit({ libraryReady: false });
  }
  const syncVisibility = () => {
    if (document.hidden) suspendPolling();
    else if (listeners.size) void refresh();
  };
  document.addEventListener?.('visibilitychange', syncVisibility);
  const failure = error => `${error?.message || '音乐服务连接失败，请刷新重试。'}${error?.code ? ` (${error.code})` : ''}`;
  const unreachable = error => !error?.code || ['core_unavailable', 'core_exited', 'core_start_failed',
    'dependency_missing', 'core_start_timeout', 'core_request_timeout', 'rpc_timeout'].includes(error.code);
  const project = (value, libraryVersion, playbackVersion = null, platformVersion = platformEpoch) => {
    const patch = { ...value };
    delete patch.libraryPending;
    delete patch.libraryRevision;
    if (platformVersion !== platformEpoch) { delete patch.platforms; delete patch.platformError; }
    else if (patch.platformError) patch.platforms = {};
    else if (Object.hasOwn(patch, 'platforms')) patch.platformError = '';
    if (libraryVersion !== libraryEpoch) { delete patch.library; delete patch.libraryError; }
    else if (Object.hasOwn(patch, 'library')) patch.libraryError ??= '';
    const incoming = patch.snapshot, current = state.snapshot;
    if (incoming?.musicAccount && current?.musicAccount && incoming.musicAccount.revision < current.musicAccount.revision) {
      for (const key of ['snapshot', 'platforms', 'platformError', 'library', 'libraryError', 'libraryReady', 'insights', 'persona']) delete patch[key];
      return patch;
    }
    // Startup retains revision but advances commandVersion and restores pause.
    // Apply ordering to every entrance, including polling and command replies.
    const older = incoming && current && (incoming.revision < current.revision
      || (incoming.revision === current.revision && incoming.commandVersion < current.commandVersion));
    if ((older || libraryVersion !== libraryEpoch) && patch.persona?.discoveryJournal) {
      patch.persona = {...patch.persona, discoveryJournal: state.persona?.discoveryJournal};
    }
    if ((older || libraryVersion !== libraryEpoch || (playbackVersion !== null && playbackVersion !== playbackEpoch))
      && patch.persona?.recommendationPipeline) {
      patch.persona = {...patch.persona, recommendationPipeline: state.persona?.recommendationPipeline};
    }
    if (older || (playbackVersion !== null && playbackVersion !== playbackEpoch)) delete patch.snapshot;
    // A new playback instance changes the per-track reply and feedback state, so
    // the already-loaded profile is refreshed once; the light poll never does.
    if (patch.snapshot && (patch.snapshot.current?.playInstanceId ?? null) !== (state.snapshot?.current?.playInstanceId ?? null)) {
      scheduleProfileRefresh();
    }
    return patch;
  };
  function libraryWriteReply(value, requestedVersion) {
    const sameView = requestedVersion === libraryEpoch;
    ++libraryEpoch;
    libraryRead?.abort(); libraryRead = null;
    const reply = { ...value };
    // A query selected during the write remains the user's current view. The
    // write's old page cannot replace it; re-read that selected view instead.
    if (!sameView) { delete reply.library; delete reply.libraryError; }
    if (!Object.hasOwn(reply, 'library') && !Object.hasOwn(reply, 'libraryError')) reply.libraryPending = true;
    if (!reply.library) reply.libraryReady = false;
    return reply;
  }
  function followLibrary(pending, requestedVersion) {
    if (pending && requestedVersion === libraryEpoch && !libraryRead && !state.libraryError) {
      void controllerApi.queryLibrary(libraryOptions.query, libraryOptions.offset);
    }
  }
  function applyFeedbackPage(page, version) {
    if (version !== feedbackEpoch || page?.version !== 1 || !Number.isSafeInteger(page.revision)) return;
    if (page.revision < feedbackRevision) { feedbackRequestedRevision = page.revision; return; }
    feedbackRevision = page.revision;
    feedbackRequestedRevision = page.revision;
    feedbackOptions = { ...feedbackOptions, offset: page.offset };
    emit({ feedbackPage: page });
  }
  async function queryFeedback(query = feedbackOptions.query, filter = feedbackOptions.filter, offset = feedbackOptions.offset) {
    if (disposed || state.insights?.feedback?.managementVersion !== 1) return;
    const version = ++feedbackEpoch;
    feedbackOptions = { query, filter, offset, limit: 12 };
    feedbackRead?.abort();
    const request = new AbortController(); feedbackRead = request;
    const timeout = setTimeout(() => request.abort(), 18000);
    feedbackRequestedRevision = feedbackRevision;
    emit({ feedbackListBusy: true, feedbackError: '' });
    try {
      const result = await connection.rpc.call('/api', 'fishfm/feedback-list', feedbackOptions, request.signal);
      if (version !== feedbackEpoch) return;
      if (!result.ok) throw result.error;
      if (result.value?.accountRevision !== state.snapshot?.musicAccount?.revision) return;
      if (result.value?.feedbackPage?.version !== 1) throw { message: '反馈列表应答未就绪，请重试。' };
      applyFeedbackPage(result.value.feedbackPage, version);
    } catch (error) {
      if (version === feedbackEpoch) emit({ feedbackError: error?.message || '反馈列表未能读取，请重试。' });
    } finally {
      clearTimeout(timeout);
      if (feedbackRead === request) { feedbackRead = null; emit({ feedbackListBusy: false }); }
    }
  }
  function followPlayback() {
    clearTimeout(playbackTimer);
    if (!disposed && listeners.size && !document.hidden && state.connected
      && (state.transportPending || state.snapshot?.seekPending || ['resolving', 'selecting'].includes(state.snapshot?.status))) {
      playbackTimer = setTimeout(() => { void refresh(); }, 500);
    }
  }
  async function loadProfile() {
    if (disposed || !profileWanted || profileRead || !state.connected) return;
    const version = ++profileEpoch;
    const request = new AbortController();
    profileRead = request;
    const timeout = setTimeout(() => request.abort(), 18000);
    emit({ profileState: 'loading', profileError: '' });
    try {
      const result = await connection.rpc.call('/api', 'fishfm/profile', {}, request.signal);
      if (version !== profileEpoch || disposed) return;
      if (!result.ok) throw result.error;
      const value = result.value ?? {};
      if (value.accountRevision !== state.snapshot?.musicAccount?.revision) {
        emit({ profileState: 'idle' });
        return;
      }
      emit({ profileState: 'ready', profileError: '',
        insights: value.insights ?? state.insights,
        persona: value.persona ?? state.persona,
        summaryModels: value.summaryModels ?? state.summaryModels,
        features: { ...state.features, ...(value.features ?? {}) } });
    } catch (error) {
      if (version === profileEpoch) emit({ profileState: 'error', profileError: failure(error) });
    } finally {
      clearTimeout(timeout);
      if (profileRead === request) profileRead = null;
      if (profileDirty && !disposed) { profileDirty = false; scheduleProfileRefresh(); }
    }
  }
  function ensureProfile() {
    profileWanted = true;
    if (!disposed && state.connected && state.profileState !== 'ready' && !profileRead) void loadProfile();
  }
  function scheduleProfileRefresh() {
    if (!profileWanted) return;
    // A track that changes while the profile is loading makes that reply stale:
    // remember one more read instead of dropping the invalidation.
    if (profileRead) { profileDirty = true; return; }
    if (state.profileState !== 'ready') return;
    if (profileRefreshQueued) return;
    profileRefreshQueued = true;
    profileTimer = setTimeout(() => {
      profileRefreshQueued = false; profileTimer = null;
      if (!disposed) void loadProfile();
    }, 0);
  }
  async function refresh() {
    if (disposed || read) return;
    const version = ++epoch;
    const libraryVersion = libraryEpoch;
    const playbackVersion = playbackEpoch;
    const platformVersion = platformEpoch;
    const controller = new AbortController();
    read = controller;
    const started = globalThis.performance?.now?.() ?? Date.now();
    initializationDiagnostic('rpc-start', null, started);
    if (state.initializationState === 'idle') emit({ initializationState: 'loading' });
    let timeout, onAbort;
    // The host RPC may ignore AbortSignal. Race it explicitly so one lost
    // response cannot hold `read` forever and prevent both polling and retry.
    const interrupted = new Promise((_, reject) => {
      onAbort = () => reject({ code: 'cancelled', message: '状态读取已取消。' });
      controller.signal.addEventListener('abort', onAbort, { once: true });
      timeout = setTimeout(() => {
        reject({ code: 'rpc_timeout', message: '音乐服务状态读取超时，请重试。' });
        controller.abort();
      }, 18000);
    });
    try {
      const playbackOnly = Boolean(state.transportPending || state.snapshot?.seekPending || ['resolving', 'selecting'].includes(state.snapshot?.status));
      const page = state.library;
      const known = state.connected && !state.libraryError && !libraryRead
        && page?.revision && page.query === libraryOptions.query.trim()
        && page.offset === libraryOptions.offset && page.limit === libraryOptions.limit
        && page.accountRevision === state.snapshot?.musicAccount?.revision;
      // Explicit searches always read the selected page. A steady poll only
      // validates the page that was actually accepted for this account.
      const payload = playbackOnly ? { playbackOnly: true } : { minimal: true, library: libraryOptions,
        ...(known ? { knownLibrary: page.revision } : {}),
        ...(libraryRead ? { libraryInFlight: true } : {}) };
      const result = await Promise.race([connection.rpc.call('/api', 'fishfm/state',
        payload, controller.signal), interrupted]);
      if (version !== epoch) return;
      if (!result.ok) throw result.error;
      if (!result.value?.snapshot || typeof result.value.snapshot !== 'object') throw { code: 'invalid_state', message: '音乐服务状态应答不完整，请重试。' };
      const projected = project(result.value, libraryVersion, playbackVersion, platformVersion);
      let pending = result.value.libraryPending;
      // Typing may start a new search while validation is returning. The
      // result still describes the cached page, never the new selection.
      const checked = (payload.libraryInFlight || (known && pending)) && Object.hasOwn(result.value, 'libraryRevision');
      if (!playbackOnly && (libraryVersion === libraryEpoch || (checked && libraryRead && state.library === page))) {
        librarySuspended = false;
        if (checked) {
          const revision = result.value.libraryRevision;
          if (libraryRead) searchRevision = revision;
          // The search may have finished while the poll was in flight.
          // Compare the page we have now, not the one we started with.
          projected.libraryReady = Boolean(revision && revision === state.library.revision);
          if (!libraryRead && !projected.libraryReady) pending = true;
        } else if (pending || projected.libraryError) {
          projected.libraryReady = false;
        } else if (known && state.library === page) {
          projected.libraryReady = true;
        }
      }
      for (const key of ['snapshot', 'platforms', 'features', 'library']) {
        if (Object.hasOwn(projected, key) && sameProjection(state[key], projected[key])) projected[key] = state[key];
      }
      const discovery = projected.snapshot?.discovery;
      const finishedDiscovery = state.notice === '正在找新歌…' && discovery && !discovery.refreshing;
      const wasConnected = state.connected;
      emit({ ...projected, initializationState: 'ready', connected: true, error: '', ...(finishedDiscovery ? {
        notice: discovery.state === 'disabled' ? '探索已关闭。' : discovery.reason && discovery.reason !== 'no-unfamiliar-candidates'
          ? '新歌没找成功，请查看状态。' : '新歌列表已更新。',
      } : {}) });
      followLibrary(pending, libraryVersion);
      if (profileWanted && state.profileState === 'idle' && !profileRead) void loadProfile();
      // A reconnect can leave the cached profile stale; refresh it once.
      else if (profileWanted && !wasConnected && state.profileState === 'ready') scheduleProfileRefresh();
      else if (profileWanted && !wasConnected && state.profileState === 'error') ensureProfile();
      initializationDiagnostic('rpc-ok', null, started);
    } catch (error) {
      initializationDiagnostic('rpc-error', error?.code, started);
      if (version === epoch) emit({ initializationState: 'error', connected: false, error: failure(error), errorCode: error?.code ?? null });
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener('abort', onAbort);
      if (read === controller) read = null;
      followPlayback();
    }
  }
  async function requestNetworkProxy(payload = null) {
    const saving = payload !== null;
    if (disposed || !state.connected || networkProxyWrite || (!saving && networkProxyRead)
      || (saving && !state.networkProxy)) return { ok: false };
    if (saving) { networkProxyRead?.abort(); networkProxyRead = null; }
    const version = ++networkProxyEpoch;
    const request = new AbortController();
    if (saving) networkProxyWrite = request; else networkProxyRead = request;
    const timeout = setTimeout(() => request.abort(), 15000);
    let onAbort;
    const cancelled = new Promise((_, reject) => {
      onAbort = () => reject({ code: 'rpc_timeout', message: '网络设置请求未完成，请重试。' });
      request.signal.addEventListener('abort', onAbort, { once: true });
    });
    emit({ networkProxyBusy: true, networkProxyError: '', networkProxyErrorCode: null, networkProxyNotice: '' });
    try {
      const result = await Promise.race([
        connection.rpc.call('/api', 'fishfm/network-proxy', payload ?? {}, request.signal), cancelled,
      ]);
      if (version !== networkProxyEpoch || disposed) return { ok: false };
      if (!result.ok) throw result.error;
      const incoming = result.value?.networkProxy;
      if (incoming?.version !== 1 || !Number.isSafeInteger(incoming.revision) || incoming.revision < 0
        || !['direct', 'proxy'].includes(incoming.mode) || typeof incoming.url !== 'string'
        || (saving && state.networkProxy && incoming.revision < state.networkProxy.revision)) {
        throw { code: 'invalid_network_proxy', message: '网络设置应答未就绪，请重新读取核对。' };
      }
      const networkProxy = state.networkProxy && incoming.revision < state.networkProxy.revision ? state.networkProxy : incoming;
      emit({ networkProxy, networkProxyNotice: saving
        ? (networkProxy.mode === 'direct' ? '网络设置已保存，新的音乐请求使用直连。' : '网络设置已保存，新的音乐请求使用自定义代理。') : '' });
      return { ok: true, networkProxy };
    } catch (error) {
      if (version === networkProxyEpoch && !disposed) emit({ networkProxyError: error?.message || '网络设置读取或保存失败，请重试。',
        networkProxyErrorCode: error?.code ?? null, ...(saving ? {} : { networkProxy: null }) });
      return { ok: false };
    } finally {
      clearTimeout(timeout);
      request.signal.removeEventListener('abort', onAbort);
      if (networkProxyRead === request) networkProxyRead = null;
      if (networkProxyWrite === request) networkProxyWrite = null;
      if (version === networkProxyEpoch) emit({ networkProxyBusy: Boolean(networkProxyRead || networkProxyWrite) });
    }
  }
  const controllerApi = {
    loadNetworkProxy() { return requestNetworkProxy(); },
    saveNetworkProxy(value, expectedRevision) {
      return requestNetworkProxy({ mode: value.mode, url: value.url, expectedRevision });
    },
    clearNetworkProxyFeedback() { emit({ networkProxyError: '', networkProxyErrorCode: null, networkProxyNotice: '' }); },
    async readLyrics(track, signal) {
      if (disposed) throw { code: 'cancelled', message: '歌词读取已取消。' };
      const cancellation = { code: 'lyrics_cancelled', message: '歌词读取未完成，请重试。' };
      if (signal?.aborted) throw cancellation;
      let interrupted, retryTimer;
      const cancelled = new Promise((_, reject) => {
        interrupted = () => reject(cancellation);
        signal?.addEventListener('abort', interrupted, { once: true });
        lyricReaders.add(interrupted);
      });
      try {
        // The page's original deadline and track/account cancellation cover
        // both the RPC calls and the waits. Only this read-only endpoint retries.
        for (let attempt = 0; ; attempt++) {
          if (disposed || signal?.aborted) throw cancellation;
          try {
            const result = await Promise.race([connection.rpc.call('/api', 'fishfm/lyrics', { track }, signal), cancelled]);
            if (!result.ok) throw result.error;
            return result.value.lyrics;
          } catch (error) {
            if (!isLyric503(error)) throw error;
            const delay = LYRIC_RETRY_DELAYS[attempt];
            if (delay === undefined || error.details?.retryAfterMs > delay) {
              throw { code: 'lyrics_service_unavailable', message: '歌词服务暂时不可用（503），请稍后重试。' };
            }
            await Promise.race([new Promise(resolve => { retryTimer = setTimeout(resolve, delay); }), cancelled]);
          }
        }
      } finally {
        clearTimeout(retryTimer);
        lyricReaders.delete(interrupted);
        signal?.removeEventListener('abort', interrupted);
      }
    },
    getSnapshot: () => state,
    getPlaybackTrace: () => playbackTrace.map(entry => ({ ...entry })),
    getInitializationTrace: () => initializationTrace.map(entry => ({ ...entry })),
    openGuide() {
      emit({ guideVisible: true, guideStatus: 'manual', guideStage: null });
    },
    closeGuide(status) {
      if (!['skipped', 'completed'].includes(status)) return;
      writePreference(GUIDE_KEY, { version: 1, status });
      emit({ guideVisible: false, guideStatus: status, guideStage: null });
    },
    setGuideStage(stage) {
      if (['connect', 'import', 'listen'].includes(stage)) emit({ guideStage: stage });
    },
    setPlaybackEffects(value) {
      writePreference(PLAYBACK_EFFECTS_KEY, value === true);
      emit({ playbackEffects: value === true });
    },
    setMotion(level) {
      if (!['full', 'reduced', 'off'].includes(level)) return;
      writePreference(MOTION_KEY, level);
      emit({ motion: level });
    },
    setSettingsLayout(value) {
      const next = normalizeSettingsLayout(value);
      writePreference(SETTINGS_LAYOUT_KEY, next);
      emit({ settingsLayout: next });
    },
    resetSettingsLayout() {
      const next = normalizeSettingsLayout(null);
      writePreference(SETTINGS_LAYOUT_KEY, next);
      emit({ settingsLayout: next });
    },
    async playOrPause() {
      if (state.snapshot?.current) return this.command(state.snapshot.paused ? 'resume' : 'pause');
      if (playbackControls(state).playDisabled) return;
      // Manual mode stays manual: start one library song without enabling autonomy.
      const provider = state.snapshot?.playbackSource?.provider ?? 'netease';
      const firstTrack = [state.library?.firstTrack, ...(state.library?.tracks ?? [])].find(track => track?.provider === provider);
      if (state.libraryReady && !state.snapshot?.settings?.listening && firstTrack) {
        return this.command('requestTrack', firstTrack);
      }
      return this.command('resume');
    },
    // Hidden shell overlays only need local visibility changes. They must not
    // keep the state poll alive when the main panel has also unmounted.
    subscribeVisibility(fn) {
      visibilityListeners.add(fn);
      return () => visibilityListeners.delete(fn);
    },
    subscribe(fn) {
      listeners.add(fn);
      if (listeners.size === 1) {
        if (!document.hidden) void refresh();
        timer = setInterval(() => { if (!document.hidden) refresh(); }, 2200);
      }
      return () => { listeners.delete(fn); if (!listeners.size) { clearInterval(timer); suspendPolling(); } };
    },
    refresh,
    // Called by the panel when a tab that shows insights/persona becomes visible.
    // Idempotent: the profile is fetched once, then refreshed by invalidation.
    ensureProfile,
    chooseRecommendationModel(value) {
      if (typeof value !== 'string' || (value && !state.summaryModels?.some(route => JSON.stringify([route.provider, route.model]) === value))) return false;
      emit({ recommendationChoice: value }); return true;
    },
    setFeedbackOpen(open) {
      feedbackOpen = Boolean(open);
      if (feedbackOpen) void queryFeedback();
      else { ++feedbackEpoch; feedbackRead?.abort(); feedbackRead = null; emit({ feedbackListBusy: false }); }
    },
    queryFeedback,
    async clearFeedback(item) {
      if (disposed || !state.connected || state.feedbackListBusy || state.feedbackClearBusy
        || state.insights?.feedback?.managementVersion !== 1 || !state.feedbackPage) return;
      const version = ++feedbackEpoch;
      feedbackRead?.abort(); feedbackRead = null;
      const operation = feedbackRetry?.key === item.key ? feedbackRetry : { key: item.key,
        commandId: `feedback-${Date.now()}-${Math.random().toString(36).slice(2)}`, expectedRevision: state.feedbackPage.revision };
      feedbackRetry = operation;
      const request = new AbortController(); feedbackWrite = request;
      const timeout = setTimeout(() => request.abort(), 18000);
      emit({ feedbackClearBusy: true, feedbackError: '', feedbackNotice: '' });
      try {
        const result = await connection.rpc.call('/api', 'fishfm/feedback-clear', {
          track: { provider: item.track.provider, providerTrackId: item.track.providerTrackId },
          commandId: operation.commandId, expectedRevision: operation.expectedRevision, view: feedbackOptions,
          accountRevision: state.snapshot?.musicAccount?.revision,
        }, request.signal);
        if (version !== feedbackEpoch) return;
        if (!result.ok) throw result.error;
        if (result.value?.accountRevision !== state.snapshot?.musicAccount?.revision) return;
        feedbackRetry = null;
        const summary = result.value?.feedback;
        if (summary) emit({ insights: { ...state.insights, feedback: summary } });
        applyFeedbackPage(result.value?.feedbackPage, version);
        emit({ feedbackNotice: '已撤销这首歌的推荐反馈。' });
      } catch (error) {
        if (version !== feedbackEpoch) return;
        if (error?.code) feedbackRetry = null;
        emit({ feedbackError: error?.message || '撤销结果未确认，请刷新核对或重试。' });
        if (error?.code === 'feedback_conflict') {
          await queryFeedback();
          if (feedbackWrite === request) emit({ feedbackNotice: '反馈已更新，请核对最新列表后重新操作。' });
        }
      } finally {
        clearTimeout(timeout);
        if (feedbackWrite === request) { feedbackWrite = null; emit({ feedbackClearBusy: false }); }
      }
    },
    async queryLibrary(query = libraryOptions.query, offset = 0) {
      if (disposed) return;
      const version = ++libraryEpoch;
      libraryOptions = { query, offset, limit: 12 };
      libraryRead?.abort();
      const controller = new AbortController();
      libraryRead = controller;
      let timeout, onAbort;
      const interrupted = new Promise((_, reject) => {
        onAbort = () => reject({ code: 'cancelled', message: '曲库读取已取消。' });
        controller.signal.addEventListener('abort', onAbort, { once: true });
        timeout = setTimeout(() => { reject({ code: 'rpc_timeout', message: '曲库读取超时，请重新查询。' }); controller.abort(); }, 18000);
      });
      emit({ libraryQuery: query, libraryBusy: true, libraryError: '' });
      try {
        // Finish the outstanding request before repeating the selected query.
        // A retry shares the original timeout and can be superseded by typing.
        let retryMissingStamp = true;
        for (;;) {
          searchRevision = undefined;
          const result = await Promise.race([connection.rpc.call('/api', 'fishfm/library', libraryOptions, controller.signal), interrupted]);
          if (version !== libraryEpoch) return;
          if (!result.ok) throw result.error;
          const changed = searchRevision && result.value.library?.revision !== searchRevision;
          const lostStamp = searchRevision === null && retryMissingStamp;
          if (!changed && !lostStamp) return emit(project(result.value, version));
          retryMissingStamp = false;
        }
      } catch (error) {
        if (version === libraryEpoch) emit({ libraryError: failure(error) });
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', onAbort);
        if (libraryRead === controller) { libraryRead = null; emit({ libraryBusy: false }); }
      }
    },
    requestSettings(requested) { emit({ settingsRequested: requested }); },
    setWidgetVisible(visible) {
      const next = Boolean(visible);
      writePreference(WIDGET_VISIBLE_KEY, next);
      emit({ widgetVisible: next });
    },
    setSpectrumVisible(visible) {
      const next = Boolean(visible);
      writePreference(SPECTRUM_VISIBLE_KEY, next);
      emit({ spectrumVisible: next });
    },
    setWidgetPosition(position) {
      const next = Number.isFinite(position?.left) && Number.isFinite(position?.top)
        ? { left: Math.round(position.left), top: Math.round(position.top) } : null;
      writePreference(WIDGET_POSITION_KEY, next);
      emit({ widgetPosition: next });
    },
    async setVolume(value) {
      if (disposed || !state.connected || !Number.isFinite(value) || value < 0 || value > 1) return;
      if (!volumeWrite) volumeRemembered = state.snapshot?.settings?.volume ?? 0.35;
      if (value > 0) volumeRemembered = value;
      volumeQueued = value;
      emit({ volumePending: value, volumeError: '' });
      if (volumeWrite) return;
      // One write at a time, retaining the latest drag position while it is in flight.
      while (volumeQueued !== null && !disposed && state.connected) {
        const requestedVolume = volumeQueued;
        volumeQueued = null;
        const request = new AbortController();
        volumeWrite = request;
        writes.add(request);
        const playbackVersion = ++playbackEpoch;
        const timeout = setTimeout(() => request.abort(), 25000);
        try {
          const payload = { type: 'setVolume', value: requestedVolume,
            ...(requestedVolume === 0 ? { previousVolume: volumeRemembered } : {}) };
          const result = await connection.rpc.call('/api', 'fishfm/command', payload, request.signal);
          if (disposed) return;
          if (!result.ok) throw result.error;
          emit(project(result.value, libraryEpoch, playbackVersion));
        } catch (error) {
          if (!disposed && volumeQueued === null) emit({ volumeError: failure(error), ...(unreachable(error) ? { connected: false } : {}) });
        } finally {
          clearTimeout(timeout);
          writes.delete(request);
          volumeWrite = null;
        }
      }
      volumeQueued = null;
      if (!disposed) emit({ volumePending: null });
    },
    async command(type, value) {
      if (type === 'setVolume') return this.setVolume(value);
      const transport = transportCommands.has(type);
      if (disposed || !state.connected || (!transport && (state.busy || state.transportPending))) return;
      // Pause must reach Core even when a preceding play/skip request is slow.
      // Other duplicate transport clicks are coalesced until acknowledged.
      if (transport && state.transportPending && (type !== 'pause' || state.transportPending === 'pause')
        && !(state.transportPending === 'seek' && ['seek', 'next', 'previous', 'requestTrack', 'resume'].includes(type))) return;
      if (state.platformBusy && ['resetTaste', 'resetLibrary', 'undoTasteReset'].includes(type)) return;
      const traceId = transport ? `${traceSession}-${++traceSerial}` : null;
      if (transport) trace('ui-click', { traceId, kind: type });
      const playbackVersion = ++playbackEpoch;
      let libraryVersion = libraryEpoch;
      const changesLibrary = ['resetLibrary', 'undoTasteReset'].includes(type);
      ++epoch; read?.abort(); read = null;
      const request = new AbortController(); writes.add(request);
      if (transport) {
        const superseded = transportWrite;
        transportWrite = request;
        superseded?.abort();
      }
      else settingsWrite = request;
      emit({ busy: true, ...(transport ? { transportPending: type } : {}), error: '',
        notice: transport ? '' : '正在保存…' });
      followPlayback();
      const timeout = setTimeout(() => request.abort(), 25000);
      try {
        const payload = type === 'requestTrack' ? {type,track:value} : ['setTrackFeedback', 'seek'].includes(type) ? {type,...value} : {type,value};
        if (state.snapshot?.musicAccount) payload.accountRevision = state.snapshot.musicAccount.revision;
        if (traceId) { payload.traceId = traceId; trace('rpc-sent', { traceId, kind: type }); }
        const result = await connection.rpc.call('/api', 'fishfm/command',
          ['setTrackFeedback','resetTaste','resetLibrary','undoTasteReset','setRecommendationMode'].includes(type) ? { ...payload, library: libraryOptions } : payload, request.signal);
        if (traceId) trace('rpc-received', { traceId, kind: type,
          ...(Number.isFinite(result.value?.timing?.coreReceivedAt) ? { coreReceivedAt: result.value.timing.coreReceivedAt } : {}),
          ...(Number.isFinite(result.value?.timing?.coreAcceptedAt) ? { coreAcceptedAt: result.value.timing.coreAcceptedAt } : {}) });
        if (transport && transportWrite !== request) return;
        if (!result.ok) throw result.error;
        if (traceId && result.value?.snapshot?.current?.playInstanceId) {
          traceInstances.set(result.value.snapshot.current.playInstanceId, traceId);
          if (traceInstances.size > 32) traceInstances.delete(traceInstances.keys().next().value);
        }
        const feedbackNotice = type==='setTrackFeedback' ? value.value===1?'已喜欢，将提高这首歌的排序权重':value.value===-1?'已降低这首歌的排序权重':'已撤销这首歌的反馈'
          :type==='resetTaste'?'已重置成长偏好，输入曲库保留':type==='resetLibrary'?'已清空输入曲库并重建偏好，可撤销':type==='undoTasteReset'?'已恢复最近一次重置前的数据':type==='setRecommendationMode'?'推荐来源已更新':null;
        const stateValue = changesLibrary ? libraryWriteReply(result.value, libraryVersion) : result.value;
        if (changesLibrary) libraryVersion = libraryEpoch;
        const projected = project(stateValue, libraryVersion, playbackVersion);
        emit({ ...projected, ...(changesLibrary ? { libraryBusy: false, libraryError: projected.libraryError ?? '' } : {}),
          ...(['resetTaste','resetLibrary','undoTasteReset','setRecommendationMode'].includes(type)?{summaryNotice:'',summaryError:''}:{}),...(type==='resetLibrary'?{imported:null,importAttempts:[]}:{}), notice: feedbackNotice || (transport ? '' : '已保存到本机') });
        if (changesLibrary) followLibrary(stateValue.libraryPending, libraryVersion);
      } catch (error) {
        if (transport && transportWrite !== request) return;
        const actionError = ['no_candidates', 'autonomy_blocked', 'constraint_conflict', 'invalid_command', 'media_unavailable','stale_track','summary_busy','no_reset_backup','invalid_track'].includes(error?.code);
        // 连接语义只看"Core 是否可达"：RPC 有应答（带 code 的业务/内部错误）
        // 说明服务在线，不得把未知错误码误报成连接中断；仅传输层失败或
        // core_unavailable 才断开。
        const coreUnreachable = unreachable(error);
        emit({ connected: coreUnreachable ? false : true, error: failure(error), errorCode:error?.code??null, notice: actionError ? '请调整曲目或设置后重试' : coreUnreachable ? '未确认操作，请刷新核对' : '操作没有生效，请重试或展开详情' });
      }
      finally {
        clearTimeout(timeout); writes.delete(request);
        if (transport) {
          if (transportWrite === request) { transportWrite = null; emit({ transportPending: null }); }
        } else if (settingsWrite === request) settingsWrite = null;
        emit({ busy: Boolean(transportWrite || settingsWrite) });
        followPlayback();
      }
    },
    async platformAction(action, provider, options = {}) {
      if (disposed || state.busy || !state.connected || !['netease', 'qq'].includes(provider)) return;
      const endpoint = ({ begin: 'fishfm/login-start', poll: 'fishfm/login-poll', import: 'fishfm/import',
        restore: 'fishfm/login-poll', logout: 'fishfm/logout', discovery: 'fishfm/discovery-refresh', playlists: 'fishfm/playlists',
         recoverLegacy: 'fishfm/recover-legacy-music' })[action];
      if (!endpoint || (platformWrites.has(provider) && action !== 'logout')) return;
      platformWrites.get(provider)?.abort();
      const request = new AbortController();
      platformWrites.set(provider, request);
      writes.add(request);
      const playbackVersion = playbackEpoch;
      const accountRevision = state.snapshot?.musicAccount?.revision;
      const attemptId = !state.snapshot?.musicAccount?.provider ? state.platformStates[provider]?.login?.attemptId : undefined;
      let libraryVersion = libraryEpoch;
      const updatesLibrary = action === 'import' || action === 'recoverLegacy';
      const title = provider === 'qq' ? 'QQ 音乐' : '网易云音乐';
      const update = patch => {
        const own = { ...(state.platformStates[provider] ?? {}), ...patch };
        emit({ platformStates: { ...state.platformStates, [provider]: own },
          ...(provider === 'netease' ? { login: own.login ?? null, playlists: own.playlists,
            imported: own.imported ?? null, importAttempts: own.importAttempts ?? [], notice: own.notice ?? state.notice } : {}) });
      };
      ++platformEpoch;
      const seedTrack = action === 'discovery' ? options.seedTrack ?? null : null;
      const seedLabel = seedTrack?.title || seedTrack?.providerTrackId || '';
      const scheduleSeedNoticeClear = expected => {
        clearTimeout(seedNoticeTimer);
        seedNoticeTimer = setTimeout(() => {
          seedNoticeTimer = null;
          if (!disposed && state.seedDiscoveryNotice === expected) emit({ seedDiscoveryNotice: '' });
        }, 3000);
        seedNoticeTimer.unref?.();
      };
      if (seedTrack) { clearTimeout(seedNoticeTimer); seedNoticeTimer = null; }
      update({ busy: true, error: '', notice: action === 'begin' ? `正在向${title}申请二维码…`
        : action === 'recoverLegacy' ? '正在恢复旧版资料…'
          : seedTrack ? `正在按《${seedLabel}》找相似歌…` : '正在读取平台资料…' });
      emit({ platformBusy: true, error: '', ...(seedTrack ? { seedDiscoveryBusy: true, seedDiscoveryNotice: `正在按《${seedLabel}》找相似歌…` } : {}) });
      const timeout = setTimeout(() => request.abort(), action === 'import' ? 120000 : 45000);
      try {
        const result = await connection.rpc.call('/api', endpoint, { provider, library: libraryOptions,
          ...(accountRevision !== undefined ? { accountRevision } : {}),
          ...(['poll', 'logout'].includes(action) && attemptId ? { attemptId } : {}),
          ...(action === 'restore' ? { restore: true } : {}),
          ...(seedTrack ? { seedTrack } : {}),
          ...(action === 'import' ? { source: options.source ?? null, playlistId: options.playlistId ?? null } : {}) }, request.signal);
        if (disposed || platformWrites.get(provider) !== request) return;
        if (!result.ok) throw result.error;
        if (action === 'logout') { clearTimeout(seedNoticeTimer); seedNoticeTimer = null; }
        if (result.value?.snapshot?.musicAccount?.revision < state.snapshot?.musicAccount?.revision) return;
        if (seedTrack && accountRevision !== undefined && result.value?.snapshot?.musicAccount?.revision !== accountRevision) return;
        ++platformEpoch;
        if (action === 'recoverLegacy' && result.value?.snapshot?.musicAccount?.revision !== accountRevision) return;
        const value = updatesLibrary ? libraryWriteReply(result.value, libraryVersion) : result.value;
        if (updatesLibrary) libraryVersion = libraryEpoch;
        const previous = state.platformStates[provider] ?? (provider === 'netease' ? { login: state.login } : {});
        const login = Object.hasOwn(value, 'login') ? value.login : previous.login;
        if (action === 'poll' && login) login.qrImage = previous.login?.qrImage;
        const projected = project(value, libraryVersion, playbackVersion);
        for (const key of ['login', 'playlists', 'imported', 'attempts', 'platforms', 'legacyRestored']) delete projected[key];
        const platforms = value.snapshot?.musicAccount && value.platforms ? { ...value.platforms } : { ...state.platforms };
        if (value.platformError) delete platforms[provider];
        else if (value.platforms?.[provider]) platforms[provider] = value.platforms[provider];
        const discoveryReason = value.discovery?.reason;
        const seedFeedback = seedTrack ? (
          discoveryReason === 'refresh-budget' ? '刚找过一批歌，1 分钟后再按单曲发散。'
            : discoveryReason === 'discovery-disabled' ? '已关闭新歌探索，开启后可按单曲发散。'
              : discoveryReason === 'login-required' ? `请先连接${title}账号再找相似歌。`
                : discoveryReason === 'seed-provider-mismatch' ? '仅支持按当前登录平台的歌曲发散。'
                  : `已按《${seedLabel}》发散找歌，新候选会补充进待播池。`
        ) : '';
        emit({ ...projected, platforms,
          ...(updatesLibrary ? { libraryBusy: false, libraryError: projected.libraryError ?? '' } : {}),
          ...(action === 'logout' ? { seedDiscoveryNotice: '', seedDiscoveryBusy: false } : {}),
          ...(seedTrack ? { seedDiscoveryNotice: seedFeedback } : {}), connected: true });
        if (seedTrack && seedFeedback) scheduleSeedNoticeClear(seedFeedback);
        const notice = action === 'logout' ? `已退出${provider === 'netease' ? '网易云' : title}账号，本机凭据已删除。`
          : action === 'import' ? `已读取 ${value.imported?.imported ?? 0} 首，当前曲库共 ${value.imported?.total ?? 0} 首。`
            : action === 'recoverLegacy' ? (value.legacyRestored ? '已将旧版资料恢复到当前账号。' : '没有待恢复的旧版资料。')
              : action === 'playlists' ? `已读取 ${value.playlists?.length ?? 0} 个歌单。`
              : seedTrack ? seedFeedback
              : login?.status === 'authorized' ? '登录成功，可以导入音乐。'
                : login?.status === 'scanned' ? '已扫码，请在手机上确认。'
                  : login?.status === 'expired' ? '二维码已过期，请重新获取。'
                    : action === 'begin' ? `请使用${provider === 'qq' ? '手机 QQ' : '网易云音乐 App'}扫码。` : '';
        update({ login, playlists: value.playlists ?? previous.playlists,
          imported: action === 'logout' ? null : value.imported ?? previous.imported,
          importAttempts: action === 'import' ? value.attempts ?? [] : previous.importAttempts ?? [], notice, error: '' });
        followLibrary(value.libraryPending, libraryVersion);
      } catch (error) {
        if (disposed || platformWrites.get(provider) !== request) return;
        ++platformEpoch;
        let latest = {}, recoveryError = null;
        try {
          const recoveryLibraryEpoch = libraryEpoch;
          const refreshed = await connection.rpc.call('/api', 'fishfm/state', { library: libraryOptions }, request.signal);
          if (refreshed?.ok) latest = project(refreshed.value, recoveryLibraryEpoch, playbackVersion);
          else recoveryError = refreshed?.error;
        } catch (failure) { recoveryError = failure; }
        const previous = state.platformStates[provider] ?? (provider === 'netease' ? { login: state.login } : {});
        const login = ['music_account_changed','music_login_changed','music_login_pending','music_account_connected'].includes(error.code) ? null : ['begin', 'poll'].includes(action)
          ? { ...previous.login, provider, status: 'error', qrExpired: false, identityError: error.message,
            canRetryValidation: action === 'poll' && ['login_status', 'accountInfo'].includes(error.details?.stage),
            canRetryCheck: action === 'poll' }
          : action === 'logout' && error.code === 'credential_cleanup_failed' ? null : previous.login;
        const ownPlatform = latest.platforms?.[provider];
        const platforms = { ...state.platforms };
        if (latest.platformError) delete platforms[provider];
        else if (ownPlatform) platforms[provider] = ownPlatform;
        const accountStatus = ownPlatform?.account?.status;
        let failedLogin = login;
        if (!['begin', 'poll'].includes(action) && accountStatus === 'expired') failedLogin = { provider, status: 'expired', qrExpired: false, identityError: error.message };
        if (!['begin', 'poll'].includes(action) && accountStatus === 'login_required') failedLogin = null;
        const recovered = Boolean(latest.snapshot);
        delete latest.platforms;
        const notices = { import: '导入未确认完成，请核对曲库后重试。', playlists: '读取歌单失败，请稍后重试。',
           recoverLegacy: '恢复未确认完成，请核对曲库后重试。',
          discovery: '刷新推荐失败，请稍后重试。', logout: error.code === 'credential_cleanup_failed'
            ? '账号已退出，本机凭据清理失败，请重试清理。' : '退出登录未确认，请刷新核对账号状态。',
          begin: '获取二维码失败，请重试。', poll: '登录步骤未完成，可重新扫码或刷新重试。' };
        const failedSeedNotice = '按单曲发散找歌失败，请稍后重试。';
        emit({ ...latest, platforms, connected: recovered || !unreachable(recoveryError ?? error), error: failure(error), errorCode: error.code ?? null,
          ...(seedTrack ? { seedDiscoveryNotice: failedSeedNotice } : {}) });
        if (seedTrack) scheduleSeedNoticeClear(failedSeedNotice);
        update({ login: failedLogin, ...(action === 'logout' && error.code === 'credential_cleanup_failed' ? { imported: null } : {}),
          error: failure(error), notice: notices[action], importAttempts: error.details?.attempts ?? previous.importAttempts ?? [] });
      } finally {
        clearTimeout(timeout);
        writes.delete(request);
        if (platformWrites.get(provider) === request) {
          platformWrites.delete(provider);
          update({ busy: false });
          emit({ platformBusy: platformWrites.size > 0, ...(seedTrack ? { seedDiscoveryBusy: false } : {}) });
        }
      }
    },
    clearExpressionFeedback(){emit({expressionError:'',expressionErrorCode:null,expressionNotice:''});},
    async saveExpression(style,expectedRevision){
      if(disposed||state.expressionBusy||!state.connected)return {ok:false};
      expressionWrite=new AbortController();const timeout=setTimeout(()=>expressionWrite?.abort(),15000);
      emit({expressionBusy:true,expressionError:'',expressionErrorCode:null,expressionNotice:''});
      try{
        const result=await connection.rpc.call('/api','fishfm/expression-style',{style,expectedRevision},expressionWrite.signal);
        if(!result.ok)throw result.error;
        const expression=result.value?.expression;
        if(expression?.version!==1||!Object.hasOwn(EXPRESSION_LABELS,expression.style)||!Number.isSafeInteger(expression.revision))throw {code:'invalid_expression',message:'表达设置应答未就绪，请刷新后核对。'};
        emit({expression,expressionNotice:style==='current'?'已恢复默认表达。':'表达方式已保存。'});
        return {ok:true,expression};
      }catch(error){
        emit({expressionError:error?.message||'表达方式未能保存，请重试。',expressionErrorCode:error?.code??null,...(unreachable(error)?{connected:false}:{})});
        if(error?.code==='expression_conflict')await refresh();
        return {ok:false};
      }finally{clearTimeout(timeout);expressionWrite=null;emit({expressionBusy:false});}
    },
    async personaAction(action,payload){
      if(disposed||state.summaryBusy||!state.connected)return;
      summaryWrite=new AbortController();const timeout=setTimeout(()=>summaryWrite?.abort(),action==='recommendations'?120000:65000);
      const endpoint={summary:'fishfm/persona-summary',recommendations:'fishfm/persona-recommendations',budget:'fishfm/persona-budget',output:'fishfm/persona-output',automatic:'fishfm/persona-automatic'}[action];
      const providerName=(state.snapshot?.musicAccount?.provider??state.snapshot?.playbackSource?.provider)==='qq'?'QQ 音乐':'网易云';
      const pending={summary:'正在总结聚合画像…',recommendations:`正在从${providerName}找歌，再挑一批…`,budget:'正在保存模型预算…',output:'正在保存单次输出上限…',automatic:'正在保存自动总结设置…'}[action];
      emit({summaryBusy:true,summaryError:'',summaryErrorCode:null,summaryNotice:pending,summaryLimit:null});
      try{
        if(!endpoint)throw Object.assign(new Error('未知的画像操作。'),{code:'invalid_command'});
        const result=await connection.rpc.call('/api',endpoint,payload,summaryWrite.signal);
        if(!result.ok)throw result.error;
        // This operation never overwrites live playback with a late snapshot.
        const notice=['summary','recommendations'].includes(action)?(result.value.summaryResult?.cached?'这批歌已经挑好，可以继续听。':action==='recommendations'?'挑好了，歌单已经更新。':'总结已更新。')
          :action==='automatic'?(payload?.value?'自动总结已开启，只在画像更新且预算允许时运行。':'自动总结已关闭。')
          :action==='output'?'单次输出上限已保存。':'模型预算已保存。';
        emit({persona:result.value.persona,summaryNotice:notice});
      }catch(error){
        if(action==='recommendations'){
          const feedback=recommendationFeedback(error);
          emit(feedback.expected?{summaryError:'',summaryNotice:feedback.message,summaryLimit:{code:feedback.code,details:error.details,
            remainingTokens:state.persona?.ledger?.remainingTokens}}:{summaryError:feedback.message,summaryErrorCode:feedback.code,summaryNotice:''});
          await refresh();
        }else emit({summaryError:failure(error),summaryNotice:'已有的歌单和播放状态保持。'});
      }
      finally{clearTimeout(timeout);summaryWrite=null;emit({summaryBusy:false});}
    },
    dispose() { disposed = true; ++epoch; ++libraryEpoch; ++feedbackEpoch; ++profileEpoch; ++networkProxyEpoch; networkProxyRead?.abort(); networkProxyWrite?.abort(); profileRead?.abort(); profileRead = null; clearTimeout(profileTimer); profileTimer = null; clearTimeout(seedNoticeTimer); seedNoticeTimer = null; profileRefreshQueued = false; profileDirty = false; feedbackRead?.abort(); feedbackWrite?.abort(); clearInterval(timer); clearTimeout(playbackTimer); read?.abort(); writes.forEach(request => request.abort()); libraryRead?.abort();summaryWrite?.abort();expressionWrite?.abort(); listeners.clear();
      for (const cancel of lyricReaders) cancel();
      lyricReaders.clear();
      visibilityListeners.clear();
      window.removeEventListener?.('storage', syncPlaybackEffects);
      window.removeEventListener?.('storage', syncGuidePreference);
      window.removeEventListener?.('storage', syncSettingsLayout);
      document.removeEventListener?.('visibilitychange', syncVisibility); },
  };
  return controllerApi;
}
