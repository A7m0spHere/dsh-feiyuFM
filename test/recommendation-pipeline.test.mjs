import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicStore } from '../src/storage.mjs';
import { createCoreHost, createProviderFacade, ProviderRegistry } from '../src/core-host.mjs';
import { importSeedTracks } from '../src/environment.mjs';
import { createPersonaModelService } from '../src/persona-model.mjs';
import { createPersonaScheduler, prepareRecommendations } from '../src/persona-scheduler.mjs';
import { createSettingsHandler } from '../src/ui/dsh-settings.mjs';
import {setTrackFeedback} from '../src/feedback.mjs';
import {finishSummary} from '../src/persona.mjs';
import {APPROVED_POOL_KEY,mergeApprovedFilter} from '../src/approved-pool.mjs';
import {recentPlayback} from '../src/recent-playback.mjs';
import {REVIEW_KEY,SUPPLY_POLICY} from '../src/recommendation-supply.mjs';

const route = { provider: 'configured', model: 'picker' };
const track = id => ({ provider: 'netease', providerTrackId: String(id), title: `Song ${id}`, artist: `Artist ${id}`, durationMs: 180000 });
const picked = { summary: '沿着参考歌曲挑了两首', picks: [{ i: 0, why: '与参考歌曲相近' }, { i: 2, why: '想试一点不同的' }] };
async function waitForPick(f){const deadline=Date.now()+2000;while(f.calls()===0&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(f.calls(),1);}

function fixture({ output = picked, empty = false, hold = null,recall=null } = {}) {
  const store = new MusicStore(), messages = [], prompts = [], stages = [];
  let now = 1000, account = 'test-account', id = 0, calls = 0, searches = 0,candidateIds=[2,3,4];
  store.setSetting('recommendation_mode_v1', 'filtered');
  store.setSetting('summary_daily_tokens', 100000);
  // A former model-authored playlist must not enter the new default pool.
  store.setSetting('model_recommendations_v1', { version: 1, source: 'llm-recommendations', callId: 'old',
    songs: [{ title: 'Old invented title', artist: 'Old artist' }], verified: [{ index: 0, track: track(999) }] });
  importSeedTracks({ store, provider: 'netease', source: 'playlist', sourceRef: 'references', tracks: [track(1)], requested: 1, now });
  const adapter = {
    getAccount: () => ({ status: 'authorized', accountId: account }),
    getCapabilities: () => ({ recommendation: { status: 'available' } }),
    async getDiscoveryTracks(options) {
      stages.push('netease');
      if(recall)return recall(options);
      assert.ok(options.seeds.some(seed => seed.providerTrackId === '1'), 'reference songs drive platform recall');
      return empty ? [] : candidateIds.map(id => ({ ...track(id), discovery: { source: 'netease_similar', seedTrackKey: 'netease:1' } }));
    },
    search() { searches++; throw new Error('The filter pipeline must not search model-authored titles'); },
    resolve: async item => ({ handle: `fake:${item.providerTrackId}` }),
  };
  const registry = new ProviderRegistry({ providers: { netease: adapter } });
  const facade = createProviderFacade({ registry, store, now: () => now });
  const host = createCoreHost({ store, providerRegistry: registry, platformsFacade: facade, playbackMode: 'fake', now: () => now,
    clock:{now:()=>now,sleep:async()=>{}},
    output: { write: line => messages.push(JSON.parse(line)) } });
  let ready;
  const bridge = {
    start: () => ready ??= host.start(),
    async request(message) {
      await bridge.start(); const requestId = `pipeline-${++id}`;
      await host.handle({ ...message, id: requestId });
      const answer = messages.findLast(value => value.id === requestId);
      if (answer?.ok === false||answer?.type==='error') throw Object.assign(new Error(answer.error.message), answer.error);
      return answer;
    },
    command: command => bridge.request({ type: 'command', command }),
  };
  const llm = {
    listProviders: () => [{ id: route.provider }], listModels: () => [{ id: route.model }],
    stream(options) {
      calls++; stages.push('llm');
      prompts.push(JSON.parse(options.messages[1].content[0].text));
      return (async function* () {
        if (hold) await hold;
        yield { type: 'text-delta', text: JSON.stringify(typeof output==='function'?output(prompts.at(-1)):output) };
        yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 40 } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  };
  const service = createPersonaModelService({ llm, bridge });
  const handler = createSettingsHandler(bridge, { current: service });
  return { store, host, facade, bridge, service, handler, prompts, stages, calls: () => calls, searches: () => searches,
    time: value => { now = value; }, account: value => { account = value; },candidates:value=>{candidateIds=value;},
    async close() { service.dispose(); await host.close(); store.close(); } };
}

test('reference songs flow through NetEase recall, LLM picks and local playback without generated-title lookup', async () => {
  const f = fixture();
  try {
    f.store.upsertTrack(track(2), 1000); f.store.upsertTrack(track(3), 1000);
    setTrackFeedback(f.store, track(2), 1, 1000); setTrackFeedback(f.store, track(3), -1, 1000);
    const result = await f.handler('fishfm/persona-recommendations', route);
    assert.equal(result.ok, true, result.error?.message);
    assert.deepEqual(f.stages, ['netease', 'llm']);
    assert.deepEqual(f.prompts[0].candidates.map(item => item.key), ['netease:2', 'netease:3', 'netease:4']);
    assert.deepEqual(f.prompts[0].references, [['Song 1', 'Artist 1']]);
    assert.deepEqual(f.prompts[0].candidates.map(item => item.feedback ?? null), ['liked', 'reduced', null]);
    assert.equal('candidateRevision' in f.prompts[0], false, 'batch identity stays local');
    assert.deepEqual(result.value.persona.recommendationPipeline.tracks.map(item => item.providerTrackId), ['2', '4']);
    assert.equal(result.value.persona.discoveryJournal.items.length, 2);
    assert.equal(result.value.persona.discoveryJournal.items[0].audibleHeard, false);
    assert.equal(f.host.snapshot().paused, true, 'preparing songs cannot undo user pause');
    await f.bridge.command({ type: 'resume', commandId: 'listen' }); await f.host.core.waitForIdle();
    assert.ok(['2', '4'].includes(f.host.snapshot().current.track.providerTrackId));
    assert.equal(f.host.snapshot().current.origin.modelCallId, f.store.getSetting('discovery_filter_v1').callId);
    await f.bridge.command({ type: 'next', commandId: 'listen-next' }); await f.host.core.waitForIdle();
    assert.ok(['2', '4'].includes(f.host.snapshot().current.track.providerTrackId));
    assert.equal(f.calls(), 1, 'play and next make no model requests');
    assert.equal(f.searches(), 0);
    assert.equal(f.store.countEnvironment(), 1, 'recommendations do not become uploaded reference songs');
    assert.equal(f.store.db.prepare('SELECT purpose FROM music_model_calls').get().purpose, 'discovery-filter');
    assert.equal(f.store.getSetting('recommendation_route_v1').model, route.model);
  } finally { await f.close(); }
});

test('an empty platform batch never calls the model or uses a former invented playlist', async () => {
  const f = fixture({ empty: true });
  try {
    await assert.rejects(prepareRecommendations({ ...f, route }), { code: 'no_candidates' });
    assert.equal(f.calls(), 0); assert.equal(f.facade.discoveryTracks().length, 0);
    assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM music_model_calls').get().n, 0);
  } finally { await f.close(); }
});

test('a model cannot introduce a song that NetEase did not return', async () => {
  const f = fixture({ output: { summary: 'invented', picks: [{ i: 500, why: 'invented song' }] } });
  try {
    await assert.rejects(prepareRecommendations({ ...f, route }), { code: 'invalid_recommendations' });
    assert.deepEqual(f.facade.discoveryTracks(), []);
    const row = f.store.db.prepare('SELECT status,usage_json FROM music_model_calls').get();
    assert.equal(row.status, 'failed'); assert.equal(JSON.parse(row.usage_json).outputTokens, 40);
  } finally { await f.close(); }
});

test('an empty LLM selection avoids repeated reviews while distinct manual candidates need no cooldown', async () => {
  const f = fixture({ output: { summary: '这批暂时没有合适的', picks: [] } });
  try {
    await prepareRecommendations({ ...f, route });
    assert.equal(f.facade.discoveryStatus().selectionComplete, true);
    assert.deepEqual(f.facade.discoveryTracks(), []);
    assert.equal((await f.bridge.request({ type: 'discovery-filter-status' })).filter.due, false);
    const scheduler = createPersonaScheduler(f);
    assert.equal((await scheduler.checkDiscoveryFilter()).filterSkipped, 'not_due'); scheduler.stop();
    assert.equal(f.calls(), 1);
    f.time(62000); // 平台刷新仍保留 1 分钟节流，模型不再等待 15 分钟。
    assert.equal((await f.bridge.request({type:'persona'})).persona.recommendationAvailability.reason,null);
    await assert.rejects(prepareRecommendations({...f,route}),{code:'no_candidates'});
    assert.equal(f.calls(),1,'a timestamp-only refresh cannot bill the same rejected songs again');
    f.time(123000);f.candidates([5,6,7]);
    await prepareRecommendations({...f,route});
    assert.equal(f.calls(),2,'no_candidates does not impose a manual waiting period');
    assert.equal(f.host.snapshot().paused,true);
  } finally { await f.close(); }
});

test('a candidate refresh rejects a late model response but keeps measured usage', async () => {
  const gate = Promise.withResolvers(), f = fixture({ hold: gate.promise });
  let pending;
  try {
    pending = assert.rejects(prepareRecommendations({ ...f, route }), { code: 'stale_candidates' });pending.catch(()=>{});
    await waitForPick(f);
    f.facade.clearDiscovery(); gate.resolve(); await pending;
    assert.deepEqual(f.facade.discoveryTracks(), []);
    assert.equal(f.store.db.prepare('SELECT status FROM music_model_calls').get().status, 'failed');
    assert.equal(f.store.getSetting(APPROVED_POOL_KEY,null),null);
  } finally { gate.resolve();await pending?.catch(()=>{}); await f.close(); }
});

test('pausing while the LLM picks songs keeps playback paused after completion', async () => {
  const gate = Promise.withResolvers(), f = fixture({ hold: gate.promise });
  let pending;
  try {
    pending = prepareRecommendations({ ...f, route });pending.catch(()=>{});
    await waitForPick(f);
    await f.bridge.command({ type: 'pause', commandId: 'pause-during-pick' });
    gate.resolve(); await pending; await f.host.core.waitForIdle();
    assert.equal(f.host.snapshot().paused, true); assert.equal(f.host.playback.playing, false);
  } finally { gate.resolve();await pending?.catch(()=>{}); await f.close(); }
});

test('automatic filtering can bootstrap from configured models without generating a summary first', async () => {
  const f = fixture();
  try {
    await f.bridge.start(); await f.facade.refreshDiscovery();
    const scheduler = createPersonaScheduler(f);
    assert.equal((await scheduler.checkDiscoveryFilter()).filterRan, true);
    assert.equal(f.calls(), 1); assert.equal(f.store.getSetting('recommendation_route_v1').model, route.model);
    assert.equal((await scheduler.check()).skipped, 'playlist_pipeline'); scheduler.stop();
  } finally { await f.close(); }
});

test('whole-pool refill survives 120 rapid local skips and more than twelve automatic batches in one day',async()=>{
 let recallCount=0;
 const f=fixture({recall:()=>Array.from({length:40},(_,i)=>track(1000+40*recallCount+i)).map(t=>({...t,
  discovery:{source:'netease_similar',seedTrackKey:'netease:1'}})),
  output:facts=>({summary:'controlled supply',picks:facts.candidates.slice(0,6).map((_,i)=>({i,why:'controlled'}))})});
 const scheduler=createPersonaScheduler(f);let time=1000;
 try{
  await f.bridge.start();await f.facade.refreshDiscovery();
  await scheduler.checkDiscoveryFilter();
  for(let attempt=0;attempt<3&&f.facade.discoveryStatus().playbackPool.available<SUPPLY_POLICY.target;attempt++){
   time+=60_000;f.time(time);recallCount++;await scheduler.checkDiscoveryFilter();
  }
  assert.ok(f.facade.discoveryStatus().playbackPool.available>=SUPPLY_POLICY.target,JSON.stringify({status:f.facade.discoveryStatus(),last:scheduler.last,calls:f.calls(),prompts:f.prompts.map(p=>p.candidates.length)}));
  assert.equal(f.host.snapshot().paused,true,'preloading preserves pause');
  await f.bridge.command({type:'resume',commandId:'continuous-start'});await f.host.core.waitForIdle();
  for(let i=0;i<120;i++){
   const beforeCalls=f.calls(),recent=new Set(recentPlayback(f.store).map(e=>e.trackKey));
   await f.bridge.command({type:'next',commandId:`rapid-skip-${i}`});await f.host.core.waitForIdle();
   const current=f.host.snapshot().current;
   assert.ok(current,`skip ${i} has a locally queued approved song`);
   assert.equal(recent.has(`netease:${current.track.providerTrackId}`),false,`skip ${i} respects all fifty starts`);
   assert.equal(f.calls(),beforeCalls,'next does not wait for or dispatch a model call');
   time+=12_000;f.time(time);recallCount=Math.floor(i/3)+1;
   await scheduler.checkDiscoveryFilter();
  }
  assert.ok(f.calls()>12,'the former daily count cap cannot interrupt continuous supply');
  const pool=f.facade.discoveryStatus().playbackPool;
  assert.ok(pool.available>0);assert.ok(pool.total<=100);
  await f.bridge.command({type:'pause',commandId:'continuous-pause'});
  await scheduler.checkDiscoveryFilter();assert.equal(f.host.snapshot().paused,true);
 }finally{scheduler.stop();await f.close();}
});

test('reaching the refill target before idle autoplay consumes a song stops further model requests', async () => {
  const f = fixture({ output: { summary: 'one more', picks: [{ i: 0, why: 'selected' }] } });
  const scheduler = createPersonaScheduler(f);
  try {
    f.candidates(Array.from({ length: 40 }, (_, i) => i + 200));
    await f.bridge.start();
    await f.facade.refreshDiscovery();
    const owner = f.facade.discoveryStatus().candidateOwner;
    const entries = Array.from({ length: SUPPLY_POLICY.target - 1 }, (_, i) => ({
      approvedAt: 1000, track: { ...track(100 + i), discovery: {
        source: 'netease_similar', llmRank: 1, modelCallId: 'earlier', expiresAt: 21_601_000,
      } },
    }));
    f.store.setSetting(APPROVED_POOL_KEY, { version: 1, owner, entries });
    for (const entry of entries) f.store.markUnavailable(entry.track, 'media_open_timeout', 60_000);
    await f.bridge.command({ type: 'requestTrack', track: track(1), commandId: 'play-reference' });
    await f.host.core.waitForIdle();
    f.host.playback.emit({ type: 'ended', playInstanceId: f.host.snapshot().current.playInstanceId });
    await f.host.core.waitForIdle();
    assert.equal(f.host.snapshot().current, null);
    assert.equal(f.host.snapshot().paused, false);

    f.time(60_000); // 23 prior approvals can play again, still one short.
    const status = async () => (await f.bridge.request({ type: 'discovery-filter-status' })).filter;
    const before = await status();
    assert.equal(before.playbackPool.available, 23);
    assert.equal(before.due, true);
    assert.equal((await scheduler.checkDiscoveryFilter()).filterRan, true);
    await f.host.core.waitForIdle();
    const after = await status();
    assert.equal(f.calls(), 1, 'do not pay for another batch when the 24th approval starts playback');
    assert.equal(f.host.snapshot().status, 'playing');
    assert.equal(after.playbackPool.total, 24);
    assert.equal(after.playbackPool.available, 23);
    assert.ok(after.count > 0, 'unreviewed candidates remain');
    assert.equal(after.playbackPool.replenishing, false);
    assert.equal(after.due, false);
  } finally { scheduler.stop(); await f.close(); }
});

test('a damaged filter can be replaced through the scheduler without losing the manual pause', async () => {
  const f = fixture();
  const scheduler = createPersonaScheduler(f);
  try {
    await f.bridge.start();
    await f.facade.refreshDiscovery();
    f.store.setSetting('discovery_filter_v1', {});
    f.store.db.exec("UPDATE settings SET value_json='bad json' WHERE key='discovery_filter_v1'");
    f.store.removeSetting(APPROVED_POOL_KEY);
    const before = (await f.bridge.request({ type: 'discovery-filter-status' })).filter;
    assert.ok(before.due && !before.hasFilter);
    assert.equal(before.playbackPool.available, 0);
    const result = await scheduler.checkDiscoveryFilter();
    assert.deepEqual(result, { filterRan: true });
    assert.equal(f.calls(), 1);
    const persona = (await f.bridge.request({ type: 'persona' })).persona;
    assert.equal(persona.discoveryJournal.items.length, 2);
    assert.equal(persona.recommendationPipeline.playbackPool.available, 2);
    assert.equal(f.store.getSetting('discovery_filter_v1').source, 'llm-discovery-filter');
    assert.equal(f.host.snapshot().paused, true);
  } finally { scheduler.stop(); await f.close(); }
});

test('a small latest batch does not trigger automatic calls when the whole reserve is full',async()=>{
 const f=fixture();const scheduler=createPersonaScheduler(f);
 try{
  await prepareRecommendations({...f,route});
  const owner=f.facade.discoveryStatus().candidateOwner;
  const entries=Array.from({length:24},(_,i)=>({approvedAt:1000,track:{...track(100+i),discovery:{
   source:'netease_similar',llmRank:1,modelCallId:'synthetic-approval',expiresAt:21_601_000}}}));
  f.store.setSetting(APPROVED_POOL_KEY,{version:1,owner,entries});
  assert.equal(f.facade.discoveryStatus().remaining,2);
  assert.equal(f.facade.discoveryStatus().playbackPool.available,24);
  f.candidates([5,6,7]);f.time(62000);await f.facade.refreshDiscovery({manual:true});
  assert.equal((await scheduler.checkDiscoveryFilter()).filterSkipped,'not_due');
  assert.equal(f.calls(),1);
 }finally{scheduler.stop();await f.close();}
});

test('reviewed rejections survive new refresh IDs and explicit feedback allows a fresh review',async()=>{
 const f=fixture({output:{summary:'none',picks:[]}});
 try{
  await prepareRecommendations({...f,route});const first=f.facade.discoveryStatus().candidateRevision;
  assert.equal(f.store.getSetting(REVIEW_KEY).entries.length,3);
  f.time(62000);await f.facade.refreshDiscovery({manual:true});
  assert.equal(f.facade.discoveryStatus().candidateRevision,first,'identical contents do not create a new batch');
  assert.equal(f.facade.recommendationCandidates().length,0);
  f.store.setSetting('feedback_revision_v1',1);
  assert.equal(f.facade.recommendationCandidates().length,3,'changed explicit preferences may reconsider prior rejections');
  await prepareRecommendations({...f,route});assert.equal(f.calls(),2);
  f.account('other');assert.equal(f.facade.recommendationCandidates().length,0);
  assert.equal(f.store.getSetting(REVIEW_KEY,null),null,'account changes discard review scope');
 }finally{await f.close();}
});

test('account changes discard selected songs and an exhausted playlist asks for another bounded batch', async () => {
  const f = fixture();
  try {
    await prepareRecommendations({ ...f, route });
    await f.bridge.command({ type: 'resume', commandId: 'start-batch' }); await f.host.core.waitForIdle();
    await f.bridge.command({ type: 'next', commandId: 'consume-first' }); await f.host.core.waitForIdle();
    const status=(await f.bridge.request({type:'discovery-filter-status'})).filter;
    assert.equal(status.due,false,'reviewed rejections cannot be recycled into another paid batch');
    f.time(62000);f.candidates([5,6,7]);await f.facade.refreshDiscovery({manual:true});
    assert.equal((await f.bridge.request({type:'discovery-filter-status'})).filter.due,true);
    assert.equal(f.calls(), 1);
    const current = f.host.snapshot().current.track.providerTrackId;
    assert.ok(!f.facade.recommendationCandidates().some(item => item.providerTrackId === current));
    f.account('another-account'); assert.deepEqual(f.facade.discoveryTracks(), []);
  } finally { await f.close(); }
});

test('manual batch replacement skips cooldown while shared budget still blocks platform and model requests', async () => {
  const f = fixture();
  try {
    await prepareRecommendations({ ...f, route });
    f.time(62000);f.candidates([5,6,7]); await f.facade.refreshDiscovery({ manual: true });
    const availability=(await f.bridge.request({type:'persona'})).persona.recommendationAvailability;
    assert.equal(availability.reason,null);
    assert.equal(availability.retryAt,null);
    assert.equal(availability.retryAfterMs,0);
    await prepareRecommendations({ ...f, route });
    assert.equal(f.calls(),2,'another batch can be picked within one minute');
    assert.deepEqual(f.facade.discoveryTracks().map(track=>track.providerTrackId).sort(),['2','4','5','7']);
    const beforeStages=f.stages.length;
    f.time(1000000); f.store.setSetting('summary_daily_tokens', 0);
    await assert.rejects(prepareRecommendations({ ...f, route }), { code: 'budget_exhausted' });
    assert.equal((await f.bridge.request({type:'persona'})).persona.recommendationAvailability.reason,'budget_exhausted');
    assert.equal(f.calls(), 2);
    assert.equal(f.stages.length,beforeStages,'budget prevents both platform refresh and model dispatch');
  } finally { await f.close(); }
});

test('running filter is visible across clients and a second request leaves the first batch and pause alone',async()=>{
 const gate=Promise.withResolvers(),f=fixture({hold:gate.promise});let pending;
 try{
  pending=prepareRecommendations({...f,route});await waitForPick(f);
  const view=(await f.bridge.request({type:'persona'})).persona;
  assert.equal(view.recommendationAvailability.reason,'summary_busy');
  assert.equal(view.recommendationAvailability.runningPurpose,'discovery-filter');
  assert.equal(view.ledger.today.attempts,1,'reservation/start invalidate the cached UI ledger');
  const beforeStages=f.stages.length;
  await assert.rejects(prepareRecommendations({...f,route}),{code:'summary_busy'});
  assert.equal(f.stages.length,beforeStages);
  gate.resolve();await pending;
  assert.equal((await f.bridge.request({type:'persona'})).persona.recommendationAvailability.reason,null);
  f.time(62000);f.candidates([5,6,7]);
  await prepareRecommendations({...f,route});assert.equal(f.calls(),2);
  assert.equal(f.host.snapshot().paused,true);
 }finally{gate.resolve();await pending?.catch(()=>{});await f.close();}
});

test('a smaller remaining budget reduces the candidate batch without exceeding conservative reservation', async()=>{
 const baseline=fixture();let cap;
 try{await prepareRecommendations({...baseline,route});cap=baseline.store.db.prepare('SELECT reserved_tokens FROM music_model_calls').get().reserved_tokens-1;}
 finally{await baseline.close();}
 const f=fixture();
 try{
  f.store.setSetting('summary_daily_tokens',cap);
  await prepareRecommendations({...f,route});
  assert.ok(f.prompts[0].candidates.length<3);
  assert.ok(f.store.db.prepare('SELECT reserved_tokens FROM music_model_calls').get().reserved_tokens<=cap);
  assert.equal(f.calls(),1);assert.ok(f.facade.discoveryTracks().every(track=>['2','3','4'].includes(track.providerTrackId)));
 }finally{await f.close();}
});

test('turning off autonomous listening prevents automatic model calls while manual picking remains available',async()=>{
 const f=fixture();
 try{
  await f.bridge.start();await f.facade.refreshDiscovery();
  await f.bridge.command({type:'setListening',value:false,commandId:'turn-off-auto'});
  const scheduler=createPersonaScheduler(f);
  assert.equal((await scheduler.checkDiscoveryFilter()).filterSkipped,'not_due');scheduler.stop();
  assert.equal(f.calls(),0);
  await prepareRecommendations({...f,route});assert.equal(f.calls(),1);
  assert.equal(f.host.snapshot().settings.listening,false);assert.equal(f.host.playback.playing,false);
 }finally{await f.close();}
});

test('the first real-host upgrade changes the default pipeline without clearing input, history or controls',async()=>{
 const store=new MusicStore();let host;
 try{
  importSeedTracks({store,provider:'netease',source:'playlist',tracks:[track(1)],requested:1});
  store.setSetting('recommendation_mode_v1','llm');
  store.upsertTrack(track(8),1000);
  assert.equal(store.recordHistory({playInstanceId:'before-upgrade',track:track(8),selectedBy:'user',progressSource:'audio',effectiveMs:5000,agentListening:false,audible:true,endReason:'paused',endedAt:1000}),true);
  store.setCoreState({revision:1,commandVersion:1,decisionVersion:1,settings:{listening:false,humanPlayback:false,discovery:true,discoveryRate:.7,strategy:'focus'},
    current:null,queue:[],paused:true,status:'idle',blockUntil:null,lastError:null});
  const registry=new ProviderRegistry({providers:{netease:{getAccount:()=>({status:'authorized'}),getCapabilities:()=>({recommendation:{status:'available'}}),getDiscoveryTracks:async()=>[track(8)]}}});
  const facade=createProviderFacade({registry,store});
  host=createCoreHost({store,providerRegistry:registry,platformsFacade:facade,playbackMode:'real',output:{write(){}}});
  await host.start();
  assert.equal(store.getSetting('recommendation_mode_v1'),'filtered');assert.equal(store.getSetting('recommendation_pipeline_v1'),1);
  assert.equal(store.countEnvironment(),1);assert.ok(store.getHistory('before-upgrade'));
  assert.equal(host.snapshot().settings.listening,false);assert.equal(host.snapshot().settings.humanPlayback,false);
  assert.equal(host.snapshot().settings.discoveryRate,.7);assert.equal(host.snapshot().settings.strategy,'focus');
  assert.equal(host.playback.supervisor.pid,null,'migration requires no audio process or sound');
  await facade.refreshDiscovery();
  assert.equal(facade.recommendationCandidates().some(track=>track.providerTrackId==='8'),false,'measured legacy history initializes the count window even after 30 minutes');
 }finally{await host?.close();store.close();}
});

test('successful batches retain old approvals while the journal stays on the newest batch and repeats stay blocked',async()=>{
 const f=fixture();
 try{
  await prepareRecommendations({...f,route});
  const first=f.store.getSetting('discovery_filter_v1');
  await f.bridge.command({type:'requestTrack',track:track(2),commandId:'played-first'});await f.host.core.waitForIdle();
  await f.bridge.command({type:'pause',commandId:'pause'});await f.host.core.waitForIdle();
  f.time(62000);f.candidates([5,6,7]);await prepareRecommendations({...f,route});
  assert.deepEqual(f.facade.discoveryTracks().map(t=>t.providerTrackId).sort(),['2','4','5','7']);
  assert.equal(f.facade.discoveryTracks().find(t=>t.providerTrackId==='2').discovery.modelCallId,first.callId);
  const view=(await f.bridge.request({type:'persona'})).persona;
  assert.deepEqual(view.recommendationPipeline.tracks.map(t=>t.providerTrackId),['5','7']);
  assert.equal(view.discoveryJournal.items.length,2);
  const {tracks:poolTracks,...supply}=view.recommendationPipeline.playbackPool;
  assert.deepEqual(supply,{total:4,available:3,recentBlocked:1,replenishing:true,lowWater:12,target:24});
  assert.deepEqual(poolTracks.map(t=>t.providerTrackId),['4','5','7'],'UI includes older approvals and omits the recent/current track');
  assert.deepEqual(Object.keys(poolTracks[0]).sort(),['artist','discovery','durationMs','provider','providerTrackId','title']);
  assert.deepEqual(Object.keys(poolTracks[0].discovery).sort(),['llmReason','source'],'UI projection excludes internal handles and model call metadata');
  assert.equal(recentPlayback(f.store).length,1);
  f.candidates([2,8,9]);f.time(123000);await f.facade.refreshDiscovery({manual:true});
  assert.equal(f.facade.recommendationCandidates().some(t=>t.providerTrackId==='2'),false);
  const before=JSON.stringify(f.store.getSetting(APPROVED_POOL_KEY));
  const second=f.store.getSetting('discovery_filter_v1');
  const duplicate=await f.bridge.request({type:'persona-finish',callId:second.callId,status:'completed',text:JSON.stringify(picked),usage:{inputTokens:100,outputTokens:40}});
  assert.equal(duplicate.result.duplicate,true);
  assert.equal(JSON.stringify(f.store.getSetting(APPROVED_POOL_KEY)),before);
 }finally{await f.close();}
});

test('explicit start with an imported library and no model plays once without enabling library autoplay', async () => {
  const f = fixture({ empty: true });
  try {
    await f.bridge.start();
    const start = await f.handler('fishfm/command', { type: 'resume' });
    assert.equal(start.ok, true, start.error?.message);
    await f.host.core.waitForIdle();
    const playing = f.host.snapshot();
    assert.equal(playing.status, 'playing');
    assert.equal(playing.current.track.providerTrackId, '1');
    assert.equal(playing.current.selectionTrigger, 'user-start');
    assert.equal(playing.lastSelection.fellBack, true);
    assert.equal(f.calls(), 0);

    importSeedTracks({ store: f.store, provider: 'netease', source: 'liked', tracks: [track(5)], requested: 1 });
    f.host.core.onPlaybackEvent({ type: 'ended', playInstanceId: playing.current.playInstanceId });
    await f.host.core.waitForIdle();
    assert.equal(f.host.snapshot().current, null, 'natural continuation cannot choose from the input library');

    await f.bridge.command({ type: 'banTrack', track: track(5), commandId: 'ban' });
    const blocked = await f.handler('fishfm/command', { type: 'resume' });
    // 无模型且发现缓存为空时，主动开始先接受命令并做一次有界发现刷新，再把失败
    // 如实写成状态错误；刷新不发模型请求，也不绕过禁播与最近 50 次窗口。
    await f.host.core.waitForIdle();
    assert.equal(blocked.ok, true, blocked.error?.message);
    assert.equal(f.host.snapshot().lastError?.code, 'no_candidates', 'explicit start still obeys bans and the recent window');
    assert.equal(f.host.snapshot().current, null);
    assert.equal(f.calls(), 0);
  } finally { await f.close(); }
});

test('filtered autoplay waits at the hard window and resumes only after a fresh approved batch',async()=>{
 const f=fixture();
 try{
  await prepareRecommendations({...f,route});
  await f.bridge.command({type:'chooseSelf',commandId:'start'});await f.host.core.waitForIdle();
  for(let i=0;i<2;i++){
   const current=f.host.core.snapshot().current;assert.ok(current);
   f.host.core.onPlaybackEvent({type:'ended',playInstanceId:current.playInstanceId});await f.host.core.waitForIdle();
  }
  assert.equal(f.host.core.snapshot().current,null);
  assert.equal(f.host.core.snapshot().lastSelection.reason,'recent-window-exhausted');
  assert.equal(recentPlayback(f.store).length,2,'both actual starts count even without a completed-listen duration');
  const recent=new Set(recentPlayback(f.store).map(e=>e.trackKey));
  assert.equal(f.calls(),1);
  f.candidates([5,6,7]);f.time(61001);
  await prepareRecommendations({...f,route});await f.host.core.waitForIdle();
  const current=f.host.core.snapshot().current;
  assert.ok(current,'successful batch completion resumes waiting autonomy');
  assert.equal(recent.has(`netease:${current.track.providerTrackId}`),false);
  assert.equal(f.calls(),2,'only the two planned batch calls occurred');
  await f.bridge.command({type:'pause',commandId:'pause'});await f.host.core.waitForIdle();
  const instance=current.playInstanceId;
  f.candidates([8,9,10]);f.time(121002);
  await prepareRecommendations({...f,route});await f.host.core.waitForIdle();
  assert.equal(f.host.core.snapshot().paused,true);
  assert.equal(f.host.core.snapshot().current.playInstanceId,instance,'fresh approvals never override user pause');
 }finally{await f.close();}
});

test('reset and undo clear the approved pool but preserve actual playback order',async()=>{
 const f=fixture();
 try{
  await prepareRecommendations({...f,route});
  const approved=f.store.getSetting('discovery_filter_v1');
  await f.bridge.command({type:'requestTrack',track:track(2),commandId:'start'});await f.host.core.waitForIdle();
  await f.bridge.command({type:'pause',commandId:'pause'});await f.host.core.waitForIdle();
  const recent=JSON.stringify(recentPlayback(f.store));
  for(const type of['resetTaste','undoTasteReset','resetLibrary']){
   mergeApprovedFilter(f.store,approved,1000);
   await f.bridge.command({type,value:{clearFeedback:false},commandId:`reset-${type}`});
   assert.equal(f.store.getSetting(APPROVED_POOL_KEY,null),null);
   assert.equal(JSON.stringify(recentPlayback(f.store)),recent);
  }
 }finally{await f.close();}
});

test('a same-revision completion for a different account cannot approve any songs',async()=>{
 const f=fixture();
 try{
  await f.bridge.start();await f.facade.refreshDiscovery();
  const {plan}=await f.bridge.request({type:'persona-reserve',...route,purpose:'discovery-filter'});
  const status=f.facade.discoveryStatus();
  const result=finishSummary({store:f.store,callId:plan.callId,status:'completed',text:JSON.stringify(picked),usage:{inputTokens:100,outputTokens:40},now:1001,
   candidateRevision:status.candidateRevision,candidateOwner:'other-account'});
  assert.equal(result.success,false);assert.equal(result.code,'stale_candidates');
  assert.equal(f.store.getSetting(APPROVED_POOL_KEY,null),null);
  assert.equal(f.store.db.prepare('SELECT status,usage_json FROM music_model_calls').get().status,'failed');
 }finally{await f.close();}
});

test('an account change rejects an in-flight filter without retaining cross-account approvals',async()=>{
 const gate=Promise.withResolvers(),f=fixture({hold:gate.promise});let pending;
 try{
  pending=assert.rejects(prepareRecommendations({...f,route}),{code:'stale_candidates'});pending.catch(()=>{});
  await waitForPick(f);f.account('changed-account');f.facade.discoveryStatus();gate.resolve();await pending;
  assert.equal(f.store.getSetting(APPROVED_POOL_KEY,null),null);
  assert.equal(f.facade.discoveryTracks().length,0);
 }finally{gate.resolve();await pending?.catch(()=>{});await f.close();}
});

test('a failed pool write rolls back approval, current batch and completion accounting together',async()=>{
 const f=fixture();
 try{
  await f.bridge.start();await f.facade.refreshDiscovery();
  const {plan}=await f.bridge.request({type:'persona-reserve',...route,purpose:'discovery-filter'});
  const status=f.facade.discoveryStatus();
  f.store.db.exec("CREATE TRIGGER reject_approved_pool BEFORE INSERT ON settings WHEN NEW.key='filtered_playback_pool_v1' BEGIN SELECT RAISE(ABORT,'fixture-pool-write'); END");
  assert.throws(()=>finishSummary({store:f.store,callId:plan.callId,status:'completed',text:JSON.stringify(picked),usage:{inputTokens:100,outputTokens:40},now:1001,
   candidateRevision:status.candidateRevision,candidateOwner:status.candidateOwner}),/fixture-pool-write/);
  assert.equal(f.store.getSetting(APPROVED_POOL_KEY,null),null);
  assert.equal(f.store.getSetting('discovery_filter_v1',null),null);
  assert.equal(f.store.db.prepare('SELECT status FROM music_model_calls').get().status,'reserved');
 }finally{await f.close();}
});
