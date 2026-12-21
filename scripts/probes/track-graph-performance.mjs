// Offline, deterministic graph comparison. Pass an old track-graph.mjs for A/B.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { MusicStore } from '../../src/storage.mjs';
import { createSelector } from '../../src/selection.mjs';
import { selectRecommendationSeeds } from '../../src/recommendation.mjs';
import { createTrackGraphCache } from '../../src/track-graph.mjs';

const baseline = process.argv[2] ? await import(pathToFileURL(process.argv[2])) : null;
const now = 1800000000000;
const key = id => 'netease:' + id;
const median = samples => +samples.toSorted((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(3);

function fixture(size, artistCount, mode) {
  const store = new MusicStore();
  const tracks = Array.from({ length: size }, (_, i) => {
    const artist = id => ({ id: String(id + 1), name: 'Artist ' + id });
    const lead = artist(i % artistCount);
    return { provider: 'netease', providerTrackId: String(i), title: 'Song ' + i, artist: lead.name,
      ...(mode === 'mixed' ? { artists: i % 3 ? [lead] : [lead, artist((i + 1) % artistCount)] } : {}) };
  });
  store.transaction(() => {
    for (const [i, track] of tracks.entries()) {
      const source = mode === 'playlist' ? 'playlist' : 'liked';
      store.upsertTrack(track, now);
      store.addEnvironmentEntry({ track, source }, now);
      store.recordEnvironmentSource({ track, source, sourceRef: source === 'playlist' ? 'A' : '' }, now);
      if (mode === 'mixed') {
        for (const n of [5, 11]) store.recordEnvironmentSource({ track, source: 'playlist', sourceRef: n + '-' + i % n }, now);
      }
    }
  });
  const finish = i => store.recordHistory({ playInstanceId: 'history-' + i, track: tracks[(i * 19) % size],
    selectedBy: 'agent', progressSource: 'audio', effectiveMs: 90000, agentListening: true,
    audible: false, endReason: 'ended', endedAt: now - (500 - i) * 100000 });
  for (let i = 0; i < 400; i++) finish(i);
  return { store, tracks, finish };
}

function measure(cache, size) {
  const cold = [], full = [];
  for (let i = 0; i < 3; i++) {
    cache.invalidate();
    global.gc?.();
    const start = performance.now();
    const graph = cache.get();
    cold.push(performance.now() - start);
    // Include deferred centrality, seed neighbors and 100 x 5 selection reads.
    assert.ok(graph.maxDegree > 0);
    for (let j = 0; j < 4; j++) graph.neighbors(key(j));
    for (let j = 0; j < 500; j++) graph.similarity(key(j % 100), key((j % 5 + 101) % size));
    full.push(performance.now() - start);
  }
  return { coldMs: median(cold), fullMs: median(full) };
}

function refresh(cache, invalidate) {
  if (invalidate) cache.invalidate();
  const start = performance.now();
  const graph = cache.get();
  assert.ok(graph.maxDegree > 0);
  return +(performance.now() - start).toFixed(3);
}

function verify({ store, tracks }, before, after, exhaustive) {
  const old = before.get(), current = after.get();
  assert.equal(current.size, old.size);
  assert.equal(current.maxDegree, old.maxDegree);
  for (let i = 0; i < tracks.length; i++) {
    assert.equal(current.degree(key(i)), old.degree(key(i)));
    if (!exhaustive && i >= 4) continue;
    assert.deepEqual([...current.neighbors(key(i))], [...old.neighbors(key(i))]);
    for (let j = 0; j < tracks.length; j++) assert.equal(current.similarity(key(i), key(j)), old.similarity(key(i), key(j)));
  }
  const decisions = graphCache => {
    const selector = createSelector({ store, graphCache, now: () => now, listFamiliar: () => tracks.slice(0, 100) });
    return Array.from({ length: 8 }, () => selector.decide({ discoveryRate: 0 }));
  };
  assert.deepEqual(decisions(after), decisions(before));
  const seeds = graph => selectRecommendationSeeds({ store, graph, now });
  assert.deepEqual(seeds(current), seeds(old));
}

for (const [size, artists, mode] of [[300,50,'playlist'], [1000,50,'playlist'], [300,15,'mixed'],
  [10000,1000,'liked'], [10000,50,'liked']]) {
  const data = fixture(size, artists, mode);
  const { store } = data;
  try {
    const before = baseline?.createTrackGraphCache({ store });
    const after = createTrackGraphCache({ store });
    const result = { size, artists, mode };
    if (before) result.baseline = measure(before, size);
    result.current = measure(after, size);
    data.finish(400);
    if (before) result.baseline.historyMs = refresh(before, true);
    result.current.historyMs = refresh(after, false);
    if (before) {
      verify(data, before, after, mode === 'mixed');
      result.matched = true;
    }
    console.log(JSON.stringify(result));
  } finally { store.close(); }
}
