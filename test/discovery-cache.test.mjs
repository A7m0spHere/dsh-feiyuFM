import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiscoveryCache } from '../src/discovery.mjs';
import { MusicStore } from '../src/storage.mjs';
import { ProviderRegistry, createProviderFacade, createCoreHost } from '../src/core-host.mjs';
import { importSeedTracks } from '../src/environment.mjs';
const t = id => ({ provider: 'netease', providerTrackId: String(id), title: `Song ${id}`, durationMs: 60_000 });
function fixture() {
  const store = new MusicStore();
  let time = 1000, account = 'account-a', calls = 0, pending = null, failing = false;
  const adapter = { getAccount: () => ({ status: 'authorized', accountId: account }), getCapabilities: () => ({ recommendation: { status: 'available' } }),
    getDiscoveryTracks: async () => { calls++; if (pending) return pending; if (failing) throw new Error('network'); return [t(1),t(2),t(3),t(3)]; },
    resolve: async () => ({ handle: 'fake:discovery' }) };
  const registry = new ProviderRegistry({ providers: { netease: adapter } });
  const cache = createDiscoveryCache({ registry, store, now: () => time });
  return { store, cache, registry, calls: () => calls, time: value => { time = value; }, account: value => { account = value; }, pending: value => { pending = value; }, fail: value => { failing = value; } };
}
test('discovery filters imported, effectively heard and unavailable tracks without adding to the user environment', async () => {
  const f = fixture();
  try {
    importSeedTracks({ store: f.store, provider: 'netease', source: 'recent', tracks: [t(1)], requested: 1 });
    f.store.upsertTrack(t(2),1000);
    f.store.recordHistory({ playInstanceId:'heard',track:t(2),selectedBy:'agent',progressSource:'audio',effectiveMs:40_000,agentEffectiveMs:40_000,agentListening:true,audible:true,endReason:'ended',endedAt:1000 });
    f.cache.setEnabled(true); await f.cache.refresh();
    assert.deepEqual(f.cache.tracks().map(x=>x.providerTrackId),['3']);
    assert.equal(f.store.countEnvironment(),1);
    assert.equal(f.store.listAgentKnownTracks()[0].provider_track_id,'2');
    f.store.markUnavailable(t(3),'media_unavailable',10_000);
    assert.equal(f.cache.tracks().length,0);
    assert.equal(f.cache.status().state,'empty');
  } finally { f.cache.close(); f.store.close(); }
});
test('single flight, budget and off/on toggles bound refreshes; late results cannot repopulate a disabled pool', async () => {
  const f = fixture(); let release;
  f.pending(new Promise(resolve=>{release=resolve;}));
  try {
    f.cache.setEnabled(true);
    const first=f.cache.refresh(), second=f.cache.refresh();
    assert.equal(first,second);
    await Promise.resolve(); assert.equal(f.calls(),1);
    f.cache.setEnabled(false); release([t(3)]); await first;
    assert.equal(f.cache.tracks().length,0);
    f.cache.setEnabled(true); await f.cache.refresh();
    assert.equal(f.calls(),1,'toggle must not bypass request budget');
    f.time(2_000_000); f.pending(null); await f.cache.refresh();
    assert.equal(f.calls(),2);
  } finally { f.cache.close(); f.store.close(); }
});

test('filter status counts usable ranked candidates and stops requesting a fresh filter again', async () => {
  const f = fixture();
  f.store.setSetting('recommendation_mode_v1', 'llm');
  const facade = createProviderFacade({ registry: f.registry, store: f.store, now: () => 1000 });
  const messages = [];
  const host = createCoreHost({ store: f.store, providerRegistry: f.registry, platformsFacade: facade,
    playbackMode: 'fake', now: () => 1000, output: { write: line => messages.push(JSON.parse(line)) } });
  try {
    await host.start();
    await facade.refreshDiscovery();
    f.store.setSetting('discovery_filter_v1', { generatedAt: 1001, picks: [
      { trackKey: 'netease:1', rank: 1, reason: 'matched' },
      { trackKey: 'netease:2', rank: 2, reason: 'matched' },
      { trackKey: 'netease:missing', rank: 3, reason: 'not cached' },
    ] });
    f.store.markUnavailable(t(2), 'media_unavailable', 10000);
    assert.equal(facade.discoveryStatus().picked, 1);
    await host.handle({ type: 'discovery-filter-status', id: 'fresh' });
    assert.equal(messages.at(-1).filter.due, false);
    f.store.markUnavailable(t(1), 'media_unavailable', 10000);
    assert.equal(facade.discoveryStatus().picked, 0);
    await host.handle({ type: 'discovery-filter-status', id: 'exhausted' });
    assert.equal(messages.at(-1).filter.due, true, 'unranked candidates still need filtering when all picks are unavailable');
  } finally { await host.close(); f.cache.close(); f.store.close(); }
});
test('temporary failures retain valid cache, expiry and account changes discard it', async () => {
  const f = fixture();
  try {
    f.cache.setEnabled(true); await f.cache.refresh();
    f.time(2_000_000); f.fail(true); await f.cache.refresh();
    assert.equal(f.cache.status().state,'ready'); assert.equal(f.cache.tracks().length,3);
    f.time(30_000_000); assert.equal(f.cache.tracks().length,0);
    f.account('account-b'); assert.equal(f.cache.tracks().length,0);
    assert.equal(f.store.getSetting('discovery_cache_v1').entries.length,0);
  } finally { f.cache.close(); f.store.close(); }
});
test('discovery shutdown drops late network results without touching a closed store', async () => {
  const f = fixture(); let reject;
  f.pending(new Promise((_, fail)=>{reject=fail;}));
  f.cache.setEnabled(true); const work=f.cache.refresh(); await Promise.resolve();
  f.cache.close(); f.store.close(); reject(new Error('late-network-error'));
  await assert.doesNotReject(work);
});
test('a background discovery request never blocks a user pause and keeps ready as the first host message', async () => {
  const f = fixture(); let release;
  f.pending(new Promise(resolve=>{release=resolve;}));
  const facade=createProviderFacade({registry:f.registry,store:f.store,now:()=>1000});
  const messages=[];
  const host=createCoreHost({store:f.store,providerRegistry:f.registry,platformsFacade:facade,playbackMode:'fake',output:{write(line){messages.push(JSON.parse(line));}}});
  try {
    await host.start(); assert.equal(messages[0].type,'ready');
    await host.handle({type:'command',command:{type:'pause',commandId:'pause-during-refresh'}});
    assert.equal(host.snapshot().paused,true);
    release([t(3)]); await facade.refreshDiscovery();
    assert.equal(host.snapshot().paused,true,'refresh does not start music');
  } finally { await host.close(); f.cache.close(); f.store.close(); }
});

test('refill rotates reference seeds, accumulates fresh candidates and persists its cursor across restart',async()=>{
 const store=new MusicStore(),rounds=[];let time=1000,cache;
 const references=Array.from({length:12},(_,i)=>({...t(i+1),artist:`Artist ${i+1}`}));
 importSeedTracks({store,provider:'netease',source:'playlist',tracks:references,requested:12,now:time});
 const registry=new ProviderRegistry({providers:{netease:{getAccount:()=>({status:'authorized',accountId:'a'}),
  getCapabilities:()=>({recommendation:{status:'available'}}),getDiscoveryTracks:async({seeds})=>{
   rounds.push(seeds.map(t=>t.providerTrackId));return seeds.map(t=>({...t,providerTrackId:String(100+Number(t.providerTrackId))}));
  }}}});
 try{
  cache=createDiscoveryCache({registry,store,now:()=>time});cache.setEnabled(true);await cache.refresh();
  time+=60_000;await cache.refresh({replenish:true});
  assert.equal(rounds.length,2,'a low reserve need not wait thirty minutes for recall');
  assert.equal(new Set(rounds.flat()).size,6);assert.equal(cache.candidates().length,6,'new recalls retain unexpired earlier candidates');
  cache.close();time+=60_000;
  cache=createDiscoveryCache({registry,store,now:()=>time});cache.setEnabled(true);await cache.refresh({replenish:true});
  assert.equal(new Set(rounds.flat()).size,9,'restart does not reset seed rotation');
  assert.equal(cache.candidates().length,9);
 }finally{cache?.close();store.close();}
});

test('explicit seedTrack drives round-0 recall without shifting seed rotation and rejects wrong provider', async () => {
  const store = new MusicStore(), rounds = [];
  let time = 1000, cache;
  const references = Array.from({ length: 6 }, (_, i) => ({ ...t(i + 1), artist: `Artist ${i + 1}` }));
  importSeedTracks({ store, provider: 'netease', source: 'playlist', tracks: references, requested: 6, now: time });
  const registry = new ProviderRegistry({
    providers: {
      netease: {
        getAccount: () => ({ status: 'authorized', accountId: 'a' }),
        getCapabilities: () => ({ recommendation: { status: 'available' } }),
        getDiscoveryTracks: async ({ seeds }) => {
          rounds.push(seeds.map(track => track.providerTrackId));
          return seeds.map(track => ({ ...track, providerTrackId: `sim-${track.providerTrackId}`, title: `Similar ${track.title}` }));
        },
      },
    },
  });
  try {
    cache = createDiscoveryCache({ registry, store, now: () => time });
    cache.setEnabled(true);
    const mismatch = await cache.refresh({ manual: true, seedTrack: { provider: 'qq', providerTrackId: 'q1', title: 'QQ Song' } });
    assert.equal(mismatch.reason, 'seed-provider-mismatch');
    assert.equal(rounds.length, 0);

    const seed = { provider: 'netease', providerTrackId: '777', title: '絮雪', artist: 'COP' };
    await cache.refresh({ manual: true, seedTrack: seed });
    assert.deepEqual(rounds[0], ['777']);
    assert.equal(cache.status().seedTrack?.providerTrackId, '777');
    assert.equal(cache.status().seedTrack?.title, '絮雪');

    const throttled = await cache.refresh({ manual: true, seedTrack: seed });
    assert.equal(throttled.reason, 'refresh-budget');

    time += 60_000;
    await cache.refresh({ manual: true });
    assert.equal(cache.status().seedTrack, undefined, 'a normal refresh clears explicit seed indicator');
  } finally { cache?.close(); store.close(); }
});
