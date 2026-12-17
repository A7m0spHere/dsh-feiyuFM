import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { MusicStore } from '../src/storage.mjs';
import { activateMusicAccount } from '../src/music-account.mjs';
import { describeEnvironmentProfile, importSeedTracks } from '../src/environment.mjs';
import { selectRecommendationSeeds } from '../src/recommendation.mjs';
import { setTrackFeedback } from '../src/feedback.mjs';
import { createProviderFacade, ProviderRegistry } from '../src/core-host.mjs';
import { APPROVED_POOL_KEY, mergeApprovedFilter } from '../src/approved-pool.mjs';
import { describeDiscoveryJournal } from '../src/discovery-journal.mjs';
import { reserveSummary, finishSummary } from '../src/persona.mjs';
import { trackId } from '../src/contracts.mjs';

const song = id => ({ provider: 'qq', providerTrackId: String(id), title: `Song ${id}`, durationMs: 180000 });

test('batch reads retain library order, old imports and the seed rotation across a temporary ban', t => {
  const store = new MusicStore();
  t.after(() => store.close());
  const tracks = [2, 10, 3].map(song);
  for (const track of tracks) {
    store.upsertTrack(track, 1000);
    store.addEnvironmentEntry({ track, source: 'liked' }, 1000);
  }
  store.addEnvironmentEntry({ track: song(4), source: 'recent' }, 1000);
  store.upsertTrack(song(1), 1000);
  setTrackFeedback(store, song(1), 1, 1000);
  setTrackFeedback(store, song(3), -1, 1000);
  store.markUnavailable(song(2), 'media_failed', 2000);
  const singleReads = t.mock.method(store, 'getNormalizedTrack').mock;
  const familiar = store.familiarTracks('qq');
  assert.deepEqual(familiar.map(trackId), ['qq:10', 'qq:2', 'qq:3', 'qq:4', 'qq:1']);
  assert.equal(familiar[3].title, '');
  const profile = describeEnvironmentProfile(store, 1000);
  assert.equal(profile.total, 4);
  assert.deepEqual(profile.sources, {});
  const seeds = (now, offset = 0) => selectRecommendationSeeds({ store, provider: 'qq', now, offset }).map(trackId);
  assert.deepEqual(seeds(1000), ['qq:1', 'qq:10', 'qq:4']);
  assert.deepEqual(seeds(2000, 1), ['qq:10', 'qq:2', 'qq:4']);
  assert.equal(singleReads.callCount(), 0);
});

async function fixture(t, count, approved) {
  const store = new MusicStore(':memory:');
  let at = 1000;
  const user = { status: 'authorized', accountId: 'first' };
  activateMusicAccount(store, 'qq', user.accountId);
  store.setSetting('recommendation_mode_v1', 'filtered');
  store.setCoreState({ settings: { listening: true, discovery: true, discoveryRate: 50 } });
  importSeedTracks({ store, provider: 'qq', source: 'liked', tracks: [song(0)], now: at });
  const adapter = {
    getAccount: () => user,
    getCapabilities: () => ({ recommendation: { status: 'available' } }),
    getDiscoveryTracks: t.mock.fn(async () => Array.from({ length: count }, (_, i) => song(i + 1))),
  };
  const registry = new ProviderRegistry({ providers: { qq: adapter } });
  const facade = createProviderFacade({ registry, store, now: () => at });
  t.after(() => { facade.closeDiscovery(); store.close(); });
  facade.setDiscoveryEnabled(true);
  const { tracks } = await facade.refreshDiscovery();
  const { candidateOwner, candidateRevision } = facade.discoveryStatus();
  const filter = { source: 'llm-discovery-filter', generatedAt: at, callId: 'batch', candidateOwner, candidateRevision,
    tracks, picks: tracks.slice(0, approved).map((track, i) => ({ trackKey: trackId(track), rank: i + 1 })) };
  mergeApprovedFilter(store, filter, at);
  store.setSetting('discovery_filter_v1', filter);
  return { store, facade, user, adapter, tracks, advance(ms) { at += ms; } };
}

test('filtered snapshots and refill checks do not read the active account once per candidate', async t => {
  const { store, facade, advance } = await fixture(t, 100, 10);
  advance(60_000);
  const reads = t.mock.method(store, 'getSetting').mock;
  const count = () => reads.calls.filter(({ arguments: [key] }) => key === 'music_account_v1').length;
  const status = facade.discoveryStatus();
  assert.equal(status.count, 100);
  assert.equal(status.playbackPool.available, 10);
  const snapshotReads = count();
  facade.tickDiscovery();
  const tickReads = count() - snapshotReads;
  assert.ok(snapshotReads <= 2 && tickReads <= 2, JSON.stringify({ snapshotReads, tickReads }));
});

test('a malformed historical filter does not break platform status or invent approved tracks', async t => {
  const { store, facade } = await fixture(t, 4, 2);
  store.db.exec("UPDATE settings SET value_json='bad json' WHERE key='discovery_filter_v1'");
  store.removeSetting(APPROVED_POOL_KEY);
  store.setSetting('recommendation_mode_v1', 'platform');
  assert.equal(facade.discoveryStatus().picked, 0);
  store.setSetting('recommendation_mode_v1', 'filtered');
  assert.equal(facade.discoveryStatus().playbackPool.available, 0);
  assert.equal(facade.discoveryStatus().count, 4);
  assert.equal(describeDiscoveryJournal({ store, pipeline: facade.discoveryStatus() }).reason, 'no-current-batch');
});

test('a new verified batch replaces malformed filter JSON and keeps valid earlier approvals', async t => {
  const { store, facade } = await fixture(t, 4, 2);
  store.db.exec("UPDATE settings SET value_json='bad json' WHERE key='discovery_filter_v1'");
  const { status, pending } = facade.filterInputs();
  assert.deepEqual(pending.map(trackId), ['qq:3', 'qq:4']);
  const batch = { store, candidateOwner: status.candidateOwner, candidateRevision: status.candidateRevision };
  const { callId } = reserveSummary({ ...batch, snapshot: store.getCoreState(), purpose: 'discovery-filter',
    provider: 'fixture', model: 'picker', candidates: pending, now: 1001 });
  assert.throws(() => store.getSetting('discovery_filter_v1'), SyntaxError, 'reading must not mutate the old record');
  const result = finishSummary({ ...batch, callId, status: 'completed', text: '{"picks":[{"i":0}]}', now: 1002 });
  assert.equal(result.success, true);
  assert.equal(store.getSetting('discovery_filter_v1').callId, callId);
  assert.deepEqual(facade.discoveryTracks().map(trackId), ['qq:1', 'qq:2', 'qq:3']);
});

test('an old database with an unreadable filter bootstraps solely from the new picks', async t => {
  const { store, facade, tracks } = await fixture(t, 4, 2);
  const previous = store.getSetting('discovery_filter_v1');
  store.db.exec("UPDATE settings SET value_json='bad json' WHERE key='discovery_filter_v1'");
  store.removeSetting(APPROVED_POOL_KEY);
  mergeApprovedFilter(store, { ...previous, callId: 'new', picks: [{ trackKey: trackId(tracks[2]), rank: 1 }] }, 1001);
  assert.deepEqual(facade.discoveryTracks().map(trackId), ['qq:3']);
});

test('a storage failure reading the last batch must interrupt a merge into an old database', async t => {
  const { store, facade } = await fixture(t, 4, 2);
  const filter = store.getSetting('discovery_filter_v1');
  store.removeSetting(APPROVED_POOL_KEY);
  const read = store.getSetting.bind(store);
  const failure = new Error('simulated database error');
  t.mock.method(store, 'getSetting', (key, fallback) => {
    if (key === 'discovery_filter_v1') throw failure;
    return read(key, fallback);
  });
  assert.throws(() => facade.discoveryStatus(), failure);
  assert.throws(() => mergeApprovedFilter(store, filter, 1001), failure);
  assert.equal(store.getSetting(APPROVED_POOL_KEY), null);
});

test('the refill heartbeat skips candidate scoring and review scans until a request is eligible', async t => {
  const { store, facade, advance } = await fixture(t, 100, 10);
  const reviews = t.mock.method(store, 'listEnvironment').mock;
  const familiar = t.mock.method(store, 'familiarKeys').mock;
  facade.tickDiscovery();
  assert.equal(reviews.callCount(), 0);
  advance(60_000);
  facade.tickDiscovery();
  assert.equal(reviews.callCount(), 1);
  for (let i = 0; i < 5; i++) facade.tickDiscovery();
  assert.equal(reviews.callCount(), 1);
  assert.equal(familiar.callCount(), 0);
});

test('pool hysteresis survives ticks between snapshots, including an expiring ban', async t => {
  const { store, facade, tracks, advance } = await fixture(t, 25, 24);
  const pool = () => facade.discoveryStatus().playbackPool;
  assert.equal(pool().replenishing, false);
  for (let i = 0; i < 12; i++) {
    store.addConstraint({ id: String(i), kind: 'ban_track', track: tracks[i], createdAt: 1000, expiresAt: i ? 3000 : 2000 });
  }
  // No client reads at 12. The heartbeat must still remember crossing the low water mark.
  facade.tickDiscovery();
  advance(1000);
  assert.equal(pool().available, 13);
  assert.equal(pool().replenishing, true);
  advance(1000);
  assert.equal(pool().replenishing, false);
  store.setCoreState({ ...store.getCoreState(), current: { track: tracks[0] } });
  assert.equal(pool().available, 23);
  assert.equal(pool().replenishing, false);
});

test('QQ verification and account changes invalidate cached projections without a new recall', async t => {
  const { facade, user, store, advance, adapter } = await fixture(t, 3, 2);
  const status = () => facade.discoveryStatus();
  const first = status();
  assert.equal(first.playbackPool.available, 2);
  user.status = 'login_required';
  assert.deepEqual(status().playbackPool.tracks, []);
  assert.deepEqual(facade.recommendationCandidates(), []);
  user.status = 'authorized';
  user.accountId = 'second';
  assert.equal(status().count, 0, 'a newly verified identity cannot use the previous account');
  activateMusicAccount(store, 'qq', user.accountId);
  assert.notEqual(status().candidateOwner, first.candidateOwner);
  assert.equal(status().referenceCount, 0);
  assert.deepEqual(status().playbackPool.tracks, []);
  user.accountId = 'first';
  activateMusicAccount(store, 'qq', user.accountId);
  assert.deepEqual(status().playbackPool.tracks, first.playbackPool.tracks);
  advance(6 * 60 * 60_000);
  assert.equal(status().count, 0);
  assert.equal(status().playbackPool.available, 0);
  assert.equal(adapter.getDiscoveryTracks.mock.callCount(), 1);
});

test('refill during a pending request and failure backoff resumes at the retry boundary', async t => {
  const { facade, advance, adapter } = await fixture(t, 1, 1);
  const gate = Promise.withResolvers();
  const calls = () => adapter.getDiscoveryTracks.mock.callCount();
  adapter.getDiscoveryTracks.mock.mockImplementationOnce(() => gate.promise);
  advance(60_000);
  const scheduled = facade.filterInputs({ tick: true });
  assert.equal(scheduled.status.refreshing, true);
  assert.deepEqual(scheduled.pending, []);
  await turn();
  assert.equal(calls(), 2);
  advance(60_000);
  facade.tickDiscovery();
  assert.equal(facade.discoveryStatus().refreshing, true);
  gate.reject(new Error('offline'));
  await turn();
  advance(300_000 - 1);
  facade.tickDiscovery();
  await turn();
  assert.equal(calls(), 2);
  advance(1);
  facade.tickDiscovery();
  await turn();
  assert.equal(calls(), 3);
  assert.equal(facade.discoveryStatus().refreshing, false);
});
