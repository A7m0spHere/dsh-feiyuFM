// 个人相似图：歌单共现/艺人重合/播放序列三类边权，以及它在种子选择与选歌评分里的作用。
import test from 'node:test';import assert from 'node:assert/strict';
import {MusicStore} from '../src/storage.mjs';
import {importSeedTracks} from '../src/environment.mjs';
import {buildTrackGraph,createTrackGraphCache,sharedTrackGraphCache} from '../src/track-graph.mjs';
import {selectRecommendationSeeds} from '../src/recommendation.mjs';
import {createSelector} from '../src/selection.mjs';
import {factBundle} from '../src/persona.mjs';
import {STRATEGY_PURPOSE} from '../src/model-recommendations.mjs';
import {activateMusicAccount} from '../src/music-account.mjs';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const t=(id,title='Song '+id,artist='Artist '+id)=>({provider:'netease',providerTrackId:String(id),title,artist,durationMs:100000});

function graphStore(){
  const store=new MusicStore();
  // 曲 1 与曲 5 同艺人；三首进近期来源，1/2/3 同歌单 A，2/3/4 同歌单 B。
  importSeedTracks({store,provider:'netease',source:'recent',
    tracks:[t(1,'Song 1','SameArtist'),t(2),t(3),t(4),t(5,'Song 5','SameArtist')],requested:5,now:1000});
  for(const [ref,ids] of [['pl-A',[1,2,3]],['pl-B',[2,3,4]]]){
    for(const id of ids)store.recordEnvironmentSource({track:t(id),source:'playlist',sourceRef:ref},1000);
  }
  return store;
}

test('playlist co-membership, artist overlap and play sequence create weighted edges',()=>{
  const store=graphStore();try{
    const graph=buildTrackGraph(store,{});
    assert.equal(graph.size,5);
    assert.equal(graph.similarity('netease:2','netease:3'),1,'两张共享歌单的边权封顶为 1');
    assert.ok(graph.similarity('netease:1','netease:2')>=1,'同歌单直接成边');
    assert.ok(graph.similarity('netease:1','netease:5')>0&&graph.similarity('netease:1','netease:5')<1,'同艺人只有部分边权');
    assert.equal(graph.similarity('netease:1','netease:4'),0,'无共享信号的曲目对无边');
    assert.ok(graph.degree('netease:2')>graph.degree('netease:1'),'枢纽曲目的度数更高');
    // 相邻播放（间隔 <30 分钟）累计序列边权。
    store.recordHistory({playInstanceId:'p1',track:t(1,'Song 1','SameArtist'),selectedBy:'agent',progressSource:'audio',effectiveMs:40000,agentListening:true,audible:true,endReason:'ended',endedAt:10000});
    store.recordHistory({playInstanceId:'p2',track:t(6,'Song 6','OtherArtist'),selectedBy:'agent',progressSource:'audio',effectiveMs:40000,agentListening:true,audible:true,endReason:'ended',endedAt:1_000_000});
    const rebuilt=buildTrackGraph(store,{});
    assert.ok(rebuilt.similarity('netease:1','netease:6')>0,'相邻播放产生序列边');
  }finally{store.close();}
});

test('seed selection prefers graph hubs when preference is close',()=>{
  const store=new MusicStore();try{
    // 枢纽曲目 9 与两首歌同歌单；对手曲目 8 偏好相同但无任何图边。
    importSeedTracks({store,provider:'netease',source:'recent',tracks:[t(8,'Solo','SoloArtist'),t(9,'Hub','HubArtist'),t(10,'N1','N1'),t(11,'N2','N2')],requested:4,now:1000});
    for(const [ref,ids] of [['pl-H1',[9,10]],['pl-H2',[9,11]]]){
      for(const id of ids)store.recordEnvironmentSource({track:t(id),source:'playlist',sourceRef:ref},1000);
    }
    const seeds=selectRecommendationSeeds({store,limit:2,now:2000});
    assert.equal(seeds[0].providerTrackId,'9','图中心度让枢纽曲目优先成为种子');
  }finally{store.close();}
});

test('selection scores a graph-affinity bonus toward recently finished tracks',()=>{
  const store=graphStore();try{
    // 最近自然听完曲目 1；候选 2 与它同歌单（有边），候选 4 与它无边且权重相同。
    store.recordHistory({playInstanceId:'p1',track:t(1,'Song 1','SameArtist'),selectedBy:'agent',progressSource:'audio',effectiveMs:40000,agentListening:true,audible:true,endReason:'ended',endedAt:10000});
    const graphCache=createTrackGraphCache({store});
    const selector=createSelector({store,rng:()=>0,now:()=>2000,graphCache,
      listDiscovery:()=>[t(2),t(4,'Song 4','Unrelated')]});
    const decision=selector.decide({discoveryRate:1});
    assert.equal(decision.track.providerTrackId,'2','与最近常听歌曲相近的候选胜出');
    assert.ok(decision.detail.graphAffinity>0&&decision.detail.graphAffinity<=0.06,'加成有界且如实暴露');
  }finally{store.close();}
});

test('graph cache rebuilds only after invalidation',()=>{
  const store=graphStore();try{
    const cache=createTrackGraphCache({store});
    const first=cache.get();
    assert.equal(cache.get(),first,'未失效时复用同一张图');
    cache.invalidate();
    assert.notEqual(cache.get(),first,'失效后惰性重建');
  }finally{store.close();}
});

function finish(store, id, endedAt) {
  store.recordHistory({ playInstanceId: 'listen-' + endedAt, track: t(id), selectedBy: 'agent',
    progressSource: 'audio', effectiveMs: 40000, agentListening: true, audible: false, endReason: 'ended', endedAt });
}

test('shared artists, overlapping playlists and history preserve neighbor order and uncapped degrees', tcase => {
  const store = new MusicStore();
  tcase.after(() => store.close());
  const song = (id, ...ids) => ({ ...t(id), artists: ids.map(id => ({ id, name: 'artist ' + id })) });
  importSeedTracks({ store, provider: 'netease', source: 'liked',
    tracks: [song(1,'b','a'), song(2,'a','b','c'), song(3,'a'), song(4,'b'), t(5), t(6)] });
  for (const [ref, ids] of [['A',[1,5]], ['B',[1,5,6]]]) {
    for (const id of ids) store.recordEnvironmentSource({ track: t(id), source: 'playlist', sourceRef: ref }, 1);
  }
  [1,7,1,7,1,1].forEach((id, i) => finish(store, id, 1000 + i));
  const graph = buildTrackGraph(store);
  const key = 'netease:1';
  const neighbors = graph.neighbors(key);
  assert.deepEqual([...neighbors.keys()], [5,6,2,4,3,7].map(id => 'netease:' + id));
  assert.equal(graph.size, 6);
  assert.equal(graph.similarity(key, key), 0);
  assert.equal(neighbors.get('netease:5'), 1);
  assert.equal(neighbors.get('netease:2'), 2 * (0.6 * (2/3)));
  assert.equal(neighbors.get('netease:7'), 3 * 0.15);
  assert.ok(Math.abs(graph.degree(key) - 4.85) < 1e-10);
  assert.equal(graph.degree(key), graph.maxDegree);
  for (const [other, weight] of neighbors) assert.equal(graph.similarity(other, key), weight);
  neighbors.clear();
  assert.equal(graph.neighbors(key).size, 6);
});

test('seed selection reuses library relations across settings and listens without mutating old snapshots', tcase => {
  const store = graphStore();
  tcase.after(() => store.close());
  const cache = sharedTrackGraphCache(store);
  const first = cache.get();
  const original = store.listEnvironmentSources.bind(store);
  let scans = 0;
  store.listEnvironmentSources = (...args) => { scans++; return original(...args); };
  store.setSetting('recommendation_mode_v1', 'filtered');
  selectRecommendationSeeds({ store });
  assert.equal(cache.get(), first);
  finish(store, 1, 1);
  finish(store, 9, 2);
  const next = cache.get();
  assert.equal(next.similarity('netease:1','netease:9'), 0.15);
  assert.equal(first.similarity('netease:1','netease:9'), 0);
  assert.equal(next.degree('netease:1'), first.degree('netease:1') + 0.15);
  store.db.exec('UPDATE listen_history SET ended_at=4000000 WHERE ended_at=2');
  assert.equal(cache.get().similarity('netease:1','netease:9'), 0);
  assert.equal(scans, 0);
  store.upsertTrack(t(5,'Song 5','Different'), 3);
  assert.equal(cache.get().similarity('netease:1','netease:5'), 0);
  assert.equal(scans, 1);
});

test('playlist edits, rollback and same-platform account switches cannot leak cached relationships', tcase => {
  const store = new MusicStore();
  tcase.after(() => store.close());
  activateMusicAccount(store, 'netease', 'one');
  importSeedTracks({ store, provider: 'netease', tracks: [t(1), t(2), t(3)], source: 'liked' });
  const add = id => store.recordEnvironmentSource({ track: t(id), source: 'playlist', sourceRef: 'A' }, 1);
  add(1);
  const cache = createTrackGraphCache({ store });
  const first = cache.get();
  assert.throws(() => store.transaction(() => {
    add(2);
    assert.equal(cache.get().similarity('netease:1','netease:2'), 1);
    throw new Error('rollback');
  }), /rollback/);
  assert.equal(cache.get(), first);
  add(3);
  assert.deepEqual([...cache.get().neighbors('netease:1').keys()], ['netease:3']);
  store.db.exec("UPDATE environment_sources SET source_ref='B' WHERE source='playlist' AND track_key='netease:3'");
  assert.equal(cache.get().neighbors('netease:1').size, 0);
  finish(store, 1, 20);
  finish(store, 3, 30);
  assert.equal(cache.get().similarity('netease:1','netease:3'), 0.15);
  activateMusicAccount(store, 'netease', 'two');
  assert.equal(cache.get().size, 0);
  assert.equal(cache.get().maxDegree, 0);
  activateMusicAccount(store, 'netease', 'one');
  assert.equal(cache.get().similarity('netease:1','netease:3'), 0.15);
});

test('a second SQLite connection invalidates the graph even for a read-only consumer', () => {
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-graph-'));
  const path = join(directory, 'fixture.sqlite');
  const reader = new MusicStore(path), writer = new MusicStore(path);
  try {
    reader.db.exec('PRAGMA query_only = ON');
    const cache = createTrackGraphCache({ store: reader });
    assert.equal(cache.get().size, 0);
    importSeedTracks({ store: writer, provider: 'netease', tracks: [t(1), t(2)], source: 'playlist', sourceRef: 'A' });
    assert.equal(cache.get().similarity('netease:1','netease:2'), 1);
    writer.db.exec('DELETE FROM environment_sources');
    assert.equal(cache.get().neighbors('netease:1').size, 0);
  } finally {
    reader.close();
    writer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the playlist-generation facts carry structural relations, not just song names', () => {
  const store = graphStore();
  try {
    const graph = buildTrackGraph(store, {});
    const snapshot = { settings: { listening: true, humanPlayback: true, discovery: true, discoveryRate: 0.2, strategy: 'normal' }, current: null, paused: true };
    const withGraph = factBundle(store, snapshot, STRATEGY_PURPOSE, null, graph);
    assert.ok(Array.isArray(withGraph.facts.relations) && withGraph.facts.relations.length > 0, '关系事实随图进入事实包');
    const [seed, ...neighbors] = withGraph.facts.relations[0];
    assert.match(seed, / - /, '关系事实是「歌 - 艺人」形式');
    assert.ok(neighbors.length >= 1, '每首种子至少带一首相关歌曲');
    // 只发歌名/艺人，绝不泄露平台 ID。
    assert.equal(JSON.stringify(withGraph.facts).includes('netease:'), false);
    // 超出字节上限时先丢最近播放与关系，最后才减参考歌曲。
    const withoutGraph = factBundle(store, snapshot, STRATEGY_PURPOSE, null, null);
    assert.equal(withoutGraph.facts.relations, undefined, '没有图时不编造关系事实');
  } finally { store.close(); }
});
