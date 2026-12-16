// Offline, in-memory probe. Run with Node 24 before and after a change.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MusicStore } from '../../src/storage.mjs';
import { MusicCore } from '../../src/core.mjs';
import { buildSelector, createProviderFacade, ProviderRegistry } from '../../src/core-host.mjs';
import { FakePlayback, FakeProvider } from '../../src/fakes.mjs';
import { reviewContext } from '../../src/recommendation-supply.mjs';

const now = () => 1800000000000;
const digest = value => createHash('sha256').update(value).digest('hex');
const song = id => ({ provider: 'netease', providerTrackId: String(id), title: 'Track ' + id,
  artist: 'Singer ' + (id % 50), durationMs: 180000 });

function measure(store, run) {
  const read = store.getSetting;
  let accounts = 0;
  store.getSetting = function (key, fallback) {
    if (key === 'music_account_v1') accounts++;
    return read.call(this, key, fallback);
  };
  try { run(); } finally { delete store.getSetting; }
  for (let i = 0; i < 6; i++) run();
  const samples = [];
  for (let i = 0; i < 50; i++) {
    const before = performance.now();
    run();
    samples.push(performance.now() - before);
  }
  samples.sort((a, b) => a - b);
  return { accounts, p50: +samples[24].toFixed(3), p95: +samples[47].toFixed(3) };
}

function probe(library, candidates, approved) {
  const store = new MusicStore(':memory:');
  const account = { accountId: 'fixture', provider: 'netease', revision: 1, status: 'authorized' };
  const provider = new FakeProvider('netease');
  provider.setAccount('netease', account);
  const registry = new ProviderRegistry({ providers: { netease: provider } });
  const owner = 'source-v3:' + JSON.stringify(['netease', account.accountId]);
  const entries = Array.from({ length: candidates }, (_, i) => ({ ...song(50000 + i),
    discovery: { source: 'platform_recommendation', expiresAt: now() + 3600000 } }));
  store.transaction(() => {
    for (let i = 0; i < library; i++) {
      const track = song(i);
      store.upsertTrack(track, now());
      store.addEnvironmentEntry({ track, source: 'liked' }, now());
    }
  });
  store.setSetting('music_account_v1', account);
  store.setSetting('recommendation_mode_v1', 'filtered');
  store.setSetting('discovery_cache_v1', { owner, entries, candidateRevision: 'fixed' });
  const picks = entries.slice(0, Math.min(approved, 10)).map((e, i) => ({
    trackKey: 'netease:' + e.providerTrackId, rank: i + 1, reason: 'fixture' }));
  store.setSetting('discovery_filter_v1', { source: 'llm-discovery-filter', candidateOwner: digest(owner),
    tracks: entries, candidateRevision: 'fixed', callId: 'batch', generatedAt: now(), picks });
  store.setSetting('filtered_playback_pool_v1', { version: 1, owner: digest(owner),
    entries: entries.slice(0, approved).map((track, i) => ({ approvedAt: now(),
      track: { ...track, discovery: { ...track.discovery, llmRank: i + 1, modelCallId: 'batch' } } })) });
  const facade = createProviderFacade({ registry, store, now });
  try {
    const core = new MusicCore({ store, provider: facade, playback: new FakePlayback() });
    core.state.settings = { ...core.state.settings, discovery: true, listening: true, discoveryRate: 0.5 };
    store.setCoreState(core.state);
    facade.setDiscoveryEnabled(true);
    const selector = buildSelector({ store, now, listDiscovery: facade.discoveryTracks });
    const status = facade.discoveryStatus();
    const pending = facade.recommendationCandidates();
    assert.equal(status.count, candidates);
    assert.equal(status.playbackPool.available, approved);
    assert.equal(pending.length, candidates - approved);
    const result = { library, candidates, approved,
      status: measure(store, facade.discoveryStatus),
      tick: measure(store, facade.tickDiscovery),
      snapshot: measure(store, () => core.snapshot()),
      review: measure(store, () => reviewContext(store)) };
    if (process.argv.includes('--cpu') || process.argv.includes('--steady')) {
      // Time a batch so Windows process timer granularity does not round
      // almost every individual heartbeat to zero. This is not desktop CPU %.
      const ticks = process.argv.includes('--steady') ? 5000 : 300;
      const before = performance.now();
      const start = process.cpuUsage();
      for (let i = 0; i < ticks; i++) facade.tickDiscovery();
      const cpu = process.cpuUsage(start);
      result.batch = { ticks, elapsedMs: Math.round(performance.now() - before),
        cpuMs: (cpu.user + cpu.system) / 1000 };
    }
    const decisions = Array.from({ length: 8 }, () => selector.decide({ at: now(), discoveryRate: 0.5 }).track?.providerTrackId);
    assert.ok(decisions.every(Boolean));
    assert.deepEqual(facade.discoveryStatus(), status);
    result.fingerprint = digest(JSON.stringify([status, pending, decisions, reviewContext(store)]));
    return result;
  } finally {
    facade.closeDiscovery();
    store.close();
  }
}

const cases = process.argv.includes('--steady')
  ? Array.from({ length: 3 }, () => [267, 50, 28])
  : [[267, 50, 28], [1000, 100, 10], [10000, 100, 10], [10000, 100, 24], [1000, 200, 10]];
for (const args of cases) {
  console.log(JSON.stringify(probe(...args)));
}
