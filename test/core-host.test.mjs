// The core host that the DSH plugin owns: protocol, event gating, provider
// honesty, and the shutdown behaviour that makes "stopping the plugin stops the
// music" true for the real product path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { PassThrough } from 'node:stream';
import { createCoreHost, createProviderFacade, mapSessionEvent, ProviderRegistry, runCoreHost, CORE_HOST_PROTOCOL } from '../src/core-host.mjs';
import { MusicStore } from '../src/storage.mjs';
import { FakeProvider } from '../src/fakes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const track = { provider: 'netease', providerTrackId: 'h1', title: 'Host track', durationMs: 600 };

test('input resets supersede delayed and queued imports from other clients without blocking pause', async t => {
  for (const reset of ['resetLibrary', 'resetTaste', 'undoTasteReset', null]) await t.test(reset ?? 'pause-only', async () => {
    const store = new MusicStore();
    let release, entered;
    const started = new Promise(resolve => { entered = resolve; });
    const response = new Promise(resolve => { release = resolve; });
    let calls = 0;
    const adapter = {
      getAccount: () => ({ status: 'authorized' }), getCapabilities: () => ({}),
      getSeedTracks: () => { calls++; entered(); return response; },
    };
    const registry = new ProviderRegistry({ providers: { netease: adapter } });
    const facade = createProviderFacade({ registry, store });
    const out = collector();
    const host = createCoreHost({ store, providerRegistry: registry, platformsFacade: facade, playbackMode: 'fake', output: out.stream });
    try {
      await host.start();
      if (reset === 'undoTasteReset') await host.handle({ type: 'command', command: { type: 'resetLibrary', value: { clearFeedback: false } } });
      // Client A's request remains alive in Core even after its UI stops waiting.
      const late = host.handle({ id: 'client-a-timeout', type: 'import-platform', provider: 'netease' });
      await started;
      const queued = host.handle({ id: 'client-a-queued', type: 'import-platform', provider: 'netease' });
      await host.handle({ id: 'client-b-pause', type: 'command', command: { type: 'pause' } });
      assert.equal(out.messages.findLast(m => m.id === 'client-b-pause').snapshot.paused, true);
      if (reset) {
        await host.handle({ id: 'client-b-reset', type: 'command', command: { type: reset, value: { clearFeedback: false } } });
        assert.equal(out.messages.findLast(m => m.id === 'client-b-reset').ok, true);
      }
      const preferences = store.db.prepare('SELECT * FROM agent_preferences').all();
      release({ source: 'recent', tracks: [track], requested: 1 });
      await Promise.all([late, queued]);
      assert.equal(store.countEnvironment(), reset ? 0 : 1);
      if (reset) assert.deepEqual(store.db.prepare('SELECT * FROM agent_preferences').all(), preferences);
      for (const id of ['client-a-timeout', 'client-a-queued']) {
        const reply = out.messages.findLast(m => m.id === id);
        if (reset) assert.equal(reply.error.code, 'cancelled');
        else assert.equal(reply.ok, true);
      }
      assert.equal(calls, reset ? 1 : 2, 'only reset supersedes queued imports');
      await host.handle({ id: 'new-import', type: 'import-platform', provider: 'netease' });
      assert.equal(out.messages.findLast(m => m.id === 'new-import').ok, true);
      assert.equal(store.countEnvironment(), 1, 'an import issued after reset still succeeds');
    } finally { release({ source: 'recent', tracks: [], requested: 0 }); await host.close(); store.close(); }
  });
});

/** Collects protocol lines written by a host. */
function collector() {
  const messages = [];
  return {
    stream: { write: (chunk) => { for (const line of chunk.split('\n')) if (line.trim()) messages.push(JSON.parse(line)); } },
    messages,
  };
}

test('network proxy settings default to direct, survive host restart and reject stale writes', async () => {
  const store = new MusicStore();
  const out = collector();
  let host = createCoreHost({ output: out.stream, playbackMode: 'fake', store });
  try {
    await host.start();
    await host.handle({ id: 'network-read', type: 'network-proxy' });
    assert.deepEqual(out.messages.at(-1).networkProxy, { version: 1, revision: 0, mode: 'direct', url: '' });
    await host.handle({ id: 'network-write', type: 'network-proxy', value: { mode: 'proxy', url: 'http://127.0.0.1:7897' }, expectedRevision: 0 });
    assert.equal(out.messages.at(-1).networkProxy.revision, 1);
    await host.close();
    host = createCoreHost({ output: out.stream, playbackMode: 'fake', store });
    await host.start();
    await host.handle({ id: 'network-restart', type: 'network-proxy' });
    assert.deepEqual(out.messages.at(-1).networkProxy, { version: 1, revision: 1, mode: 'proxy', url: 'http://127.0.0.1:7897' });
    await host.handle({ id: 'network-stale', type: 'network-proxy', value: { mode: 'direct', url: '' }, expectedRevision: 0 });
    assert.equal(out.messages.at(-1).error.code, 'network_proxy_conflict');
    await host.handle({ id: 'network-final', type: 'network-proxy' });
    assert.equal(out.messages.at(-1).networkProxy.mode, 'proxy');
  } finally { await host.close(); store.close(); }
});

test('greets with a snapshot and answers commands in order', async () => {
  const out = collector();
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake', dbPath: ':memory:' });
  try {
    await host.start();
    assert.equal(out.messages[0].type, 'ready');
    assert.equal(out.messages[0].v, CORE_HOST_PROTOCOL);
    assert.equal(out.messages[0].snapshot.revision >= 0, true);

    await host.handle({ id: 'q', type: 'setQueue', tracks: [track] });
    assert.equal(out.messages.at(-1).type, 'result');
    assert.equal(out.messages.at(-1).id, 'q');

    await host.handle({ id: 'n', type: 'command', command: { type: 'next', commandId: 'c1' } });
    const afterNext = out.messages.at(-1);
    assert.equal(afterNext.ok, true);
    assert.equal(afterNext.snapshot.current.track.providerTrackId, 'h1');
    assert.equal(afterNext.snapshot.paused, true, 'next while paused must stay paused');

    await host.handle({ id: 's', type: 'snapshot' });
    assert.equal(out.messages.at(-1).snapshot.current.track.title, 'Host track');
  } finally {
    await host.close();
  }
});

test('reports command failures as named errors without dropping the session', async () => {
  const out = collector();
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake' });
  try {
    await host.start();
    await host.handle({ id: 'bad', type: 'command', command: { type: 'next', commandId: 'c1' } });
    const error = out.messages.at(-1);
    assert.equal(error.type, 'error');
    assert.equal(error.error.code, 'no_candidates');

    await host.handle({ id: 'unknown', type: 'not-a-thing' });
    assert.equal(out.messages.at(-1).error.code, 'invalid_command');

    await host.handle({ id: 'ok', type: 'snapshot' });
    assert.equal(out.messages.at(-1).ok, true, 'the host must keep serving after an error');
  } finally {
    await host.close();
  }
});

test('an accepted slow media command cannot hold up a pause, snapshot or shutdown', async () => {
  const provider=new FakeProvider(); provider.defer(track);
  const out=collector();
  const host=createCoreHost({provider,playbackMode:'fake',output:out.stream});
  try {
    await host.start();
    const at=Date.now();
    await host.handle({type:'command',id:'slow',command:{type:'requestTrack',track,commandId:'slow'}});
    assert.ok(Date.now()-at<1000,'acceptance must not wait for the 5s provider timeout');
    assert.equal(out.messages.at(-1).snapshot.status,'resolving');
    await host.handle({type:'command',id:'pause',command:{type:'pause',commandId:'pause-slow'}});
    await host.core.waitForIdle();
    assert.equal(host.snapshot().paused,true);
    assert.equal(host.playback.playing,false);
    await host.handle({type:'snapshot',id:'read-after-pause'});
    assert.equal(out.messages.at(-1).snapshot.paused,true);
  } finally {await host.close();}
});

test('stdio keeps processing pause while the previous track is still resolving', async () => {
  const hostUrl=new URL('../src/core-host.mjs',import.meta.url).href;
  const fakesUrl=new URL('../src/fakes.mjs',import.meta.url).href;
  const script=`import {runCoreHost} from ${JSON.stringify(hostUrl)}; import {FakeProvider} from ${JSON.stringify(fakesUrl)}; const p=new FakeProvider(); p.defer(${JSON.stringify(track)}); await runCoreHost({provider:p,playbackMode:'fake'});`;
  const child=spawn(process.execPath,['--input-type=module','--eval',script],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  const messages=[]; let buffer='';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',text=>{buffer+=text; for(let i;(i=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(line)messages.push(JSON.parse(line));}});
  const until=async predicate=>{const stop=Date.now()+2500;while(!predicate()){if(Date.now()>stop)throw new Error('stdio response timed out');await delay(10);}};
  const send=message=>child.stdin.write(`${JSON.stringify(message)}\n`);
  try {
    await until(()=>messages.some(m=>m.type==='ready'));
    send({type:'command',id:'slow',command:{type:'requestTrack',track,commandId:'stdio-slow'}});
    await until(()=>messages.some(m=>m.id==='slow'));
    send({type:'command',id:'pause',command:{type:'pause',commandId:'stdio-pause'}});
    await until(()=>messages.some(m=>m.id==='pause'));
    assert.equal(messages.find(m=>m.id==='pause').snapshot.paused,true);
    send({type:'shutdown',id:'stop'});
    await until(()=>child.exitCode!==null);
    assert.equal(child.exitCode,0);
  } finally {if(child.exitCode===null)child.kill();}
});

test('only turn/end may trigger autonomous selection; unknown events are ignored', () => {
  assert.equal(mapSessionEvent('turn/end').allowsAutonomy, true);
  assert.equal(mapSessionEvent('turn/end').kind, 'turn_end');
  assert.equal(mapSessionEvent('turn/start').kind, 'session_start');
  assert.equal(mapSessionEvent('tool/call').kind, 'activity');
  // No guessing at work phase, and no idle event exists in DSH.
  assert.equal(mapSessionEvent('idle').kind, 'unknown');
  assert.equal(mapSessionEvent('task_phase_change').kind, 'unknown');
  assert.equal(mapSessionEvent('idle').allowsAutonomy, false);
});

test('an import fills the environment, initializes taste and becomes selectable', async () => {
  const out = collector();
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake', stateIntervalMs: 1000 });
  try {
    await host.start();
    await host.handle({
      id: 'imp', type: 'import', provider: 'netease', source: 'liked', requested: 2,
      tracks: [track, { ...track, providerTrackId: 'h2', title: 'Second' }],
      seed: 11,
    });
    const answer = out.messages.at(-1);
    assert.equal(answer.ok, true);
    assert.equal(answer.import.source, 'liked');
    assert.equal(answer.import.imported, 2);
    assert.equal(answer.import.requested, 2);
    assert.equal(answer.import.degraded, false, 'a full import is not degraded');
    assert.equal(answer.taste.initialized, true);
    assert.equal(answer.taste.seed, 11);

    await host.handle({ id: 'env', type: 'environment' });
    const env = out.messages.at(-1).environment;
    assert.equal(env.total, 2);
    assert.equal(env.bySource.liked.count, 2);
    assert.equal(env.bySource.liked.label, '我喜欢');

    await host.handle({ id: 'library', type: 'library' });
    const library = out.messages.at(-1).library;
    assert.equal(library.total, 2);
    assert.equal(library.tracks[0].providerTrackId, 'h1');
    assert.equal(library.tracks[0].durationMs, 600);
    assert.deepEqual(Object.keys(library.tracks[0]).sort(), ['artist', 'durationMs', 'provider', 'providerTrackId', 'title']);

    // The newly imported tracks are selectable: the selector reads the
    // environment on every decision rather than caching it at startup.
    await host.handle({ id: 'self', type: 'command', command: { type: 'chooseSelf', commandId: 'c1' } });
    const selected = host.snapshot().lastSelection;
    assert.ok(selected?.trackKey, 'the imported environment must be selectable');
    assert.ok(['h1', 'h2'].includes(selected.trackKey.split(':')[1]));
  } finally {
    await host.close();
  }
});

test('a rejected import is reported and changes nothing', async () => {
  const out = collector();
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake' });
  try {
    await host.start();
    await host.handle({
      id: 'bad', type: 'import', provider: 'netease', source: 'recent', requested: 1,
      tracks: [{ provider: 'qq', providerTrackId: 'x', title: 'wrong platform' }],
    });
    const answer = out.messages.at(-1);
    assert.equal(answer.type, 'error');
    assert.match(answer.error.message, /received a qq track/);
    await host.handle({ id: 'env', type: 'environment' });
    assert.equal(out.messages.at(-1).environment.total, 0, 'a rejected import must leave no rows');
  } finally {
    await host.close();
  }
});

test('the host decays preferences on a schedule, so growth cannot ratchet upward forever', async () => {
  const out = collector();
  const logs = [];
  const host = createCoreHost({
    output: out.stream, playbackMode: 'fake', maintenanceIntervalMs: 300, onLog: (entry) => logs.push(entry),
  });
  try {
    await host.start();
    // A preference that was earned long ago and then left alone.
    host.store.setPreference({
      targetType: 'track', targetKey: 'netease:old', affinity: 0.9, source: 'listen',
      updatedAt: Date.now() - 60 * 24 * 60 * 60 * 1000,
    });
    const before = host.store.getPreference('track', 'netease:old').affinity;

    // stateIntervalMs * 30 is the maintenance period, so 40ms * 30 = 1.2s.
    await new Promise((resolve) => setTimeout(resolve, 1_000));

    const after = host.store.getPreference('track', 'netease:old').affinity;
    assert.ok(after < before, `a stale preference must decay (${before} -> ${after})`);
    assert.ok(after > 0.5, '60 days of decay must not overshoot past neutral');
    assert.ok(logs.some((entry) => entry.type === 'maintenance'), 'the pass is reported');
  } finally {
    await host.close();
  }
});

test('closing the host stops the maintenance pass, and a closed store is not written to', async () => {
  const out = collector();
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-maintenance-'));
  const path = join(directory, 'maintenance.sqlite');
  try {
    const host = createCoreHost({ output: out.stream, playbackMode: 'fake', maintenanceIntervalMs: 200, dbPath: path });
    await host.start();
    host.store.setPreference({
      targetType: 'track', targetKey: 'netease:old', affinity: 0.9, source: 'listen',
      updatedAt: Date.now() - 30 * 24 * 60 * 60 * 1000,
    });
    await host.close();

    // After close the interval is cleared, so nothing keeps writing. Reopen the
    // same file and confirm the value stays put across a wait.
    const reopened = new MusicStore(path);
    try {
      const first = reopened.getPreference('track', 'netease:old').affinity;
      await new Promise((resolve) => setTimeout(resolve, 700));
      assert.equal(reopened.getPreference('track', 'netease:old').affinity, first,
        'a closed host must not keep decaying in the background');
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a finished listen grows the agent preference through the host', async () => {
  const out = collector();
  const provider = new FakeProvider();
  provider.set(track, 'fake:handle');
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake', provider, stateIntervalMs: 20 });
  try {
    await host.start();
    await host.handle({
      id: 'imp', type: 'import', provider: 'netease', source: 'recent', requested: 1, tracks: [track], seed: 4,
    });
    const before = host.store.getPreference('track', 'netease:h1').affinity;

    // The agent must be the one that chose the track: a user's own pick never
    // updates agent preferences, which is exactly what the MVP requires.
    await host.handle({ id: 'user-pick', type: 'command', command: { type: 'requestTrack', track, commandId: 'cu' } });
    const userInstance = host.snapshot().current.playInstanceId;
    assert.equal(host.snapshot().current.selectedBy, 'user');
    host.core.onPlaybackEvent({ type: 'progress', playInstanceId: userInstance, positionMs: track.durationMs, progressSource: 'audio' });
    host.core.onPlaybackEvent({ type: 'ended', playInstanceId: userInstance });
    await host.handle({ id: 'wait-user', type: 'wait' });
    assert.equal(host.store.getPreference('track', 'netease:h1').affinity, before,
      'a user pick must not grow the agent preference');

    // Now let the agent choose and finish a track itself. A second track is
// imported because the first one is inside its cooldown after just playing.
    const second = { ...track, providerTrackId: 'h2', title: 'Second track' };
    provider.set(second, 'fake:handle-2');
    await host.handle({
      id: 'imp2', type: 'import', provider: 'netease', source: 'recent', requested: 2,
      tracks: [track, second], seed: 4,
    });
    await host.handle({ id: 'self', type: 'command', command: { type: 'chooseSelf', commandId: 'c1' } });
    await host.handle({ id: 'wait-self', type: 'wait' });
    const current = host.snapshot().current;
    assert.equal(current?.selectedBy, 'agent', 'the agent must own this listen');
    const agentKey = current.track.providerTrackId === 'h1' ? 'netease:h1' : 'netease:h2';
    const beforeAgent = host.store.getPreference('track', agentKey).affinity;
    host.core.onPlaybackEvent({ type: 'progress', playInstanceId: current.playInstanceId, positionMs: track.durationMs, progressSource: 'audio' });
    host.core.onPlaybackEvent({ type: 'ended', playInstanceId: current.playInstanceId });
    await host.handle({ id: 'wait', type: 'wait' });

    const after = host.store.getPreference('track', agentKey).affinity;
    assert.ok(after > beforeAgent, `an agent listen must grow the preference (${beforeAgent} -> ${after})`);
    assert.equal(host.store.getPreference('track', 'netease:h1').affinity, before,
      'the track the user picked was never listened to by the agent, so it must not grow');

    // A pause must not grow anything.
    await host.handle({ id: 'self2', type: 'command', command: { type: 'chooseSelf', commandId: 'c2' } });
    await host.handle({ id: 'pause', type: 'command', command: { type: 'pause', commandId: 'c3' } });
    await host.handle({ id: 'wait2', type: 'wait' });
    assert.equal(host.store.getPreference('track', agentKey).affinity, after, 'a pause changes nothing');
  } finally {
    await host.close();
  }
});

test('the host selects autonomously from the user environment and records the fallback', async () => {
  const out = collector();
  const provider = new FakeProvider();
  provider.set(track, 'fake:handle');
  const host = createCoreHost({
    output: out.stream, playbackMode: 'fake', provider, stateIntervalMs: 20,
  });
  try {
    await host.start();
    // Seed the environment the way a real import would, then let the agent pick.
    const { importSeedTracks } = await import('../src/environment.mjs');
    const { initializeAgentPreferences } = await import('../src/taste.mjs');
    importSeedTracks({ store: host.store, provider: 'netease', source: 'recent', requested: 1, tracks: [track] });
    initializeAgentPreferences({ store: host.store, seed: 3, now: 1 });

    // Force exploration so the fallback is deterministic rather than a coin flip.
    await host.handle({ id: 'rate', type: 'command', command: { type: 'setDiscoveryRate', value: 1, commandId: 'c0' } });
    // A fresh core is paused; only an explicit user choice starts autonomy.
    await host.handle({ id: 'self', type: 'command', command: { type: 'chooseSelf', commandId: 'c1' } });
    const decision = host.snapshot().lastSelection;
    assert.ok(decision, 'the autonomous decision must be recorded');
    assert.equal(decision.trackKey, 'netease:h1');
    assert.equal(decision.pool, 'familiar');
    assert.equal(decision.discoveryRate, 1, 'the user rate is preserved, not rewritten');
    assert.equal(decision.fellBack, true, 'exploration was attempted and had nothing to offer');
    assert.match(decision.fallbackReason, /discovery pool had no usable track/);
    assert.equal(host.snapshot().current.track.providerTrackId, 'h1');
  } finally {
    await host.close();
  }
});

test('the selector is reproducible from the stored agent seed', async () => {
  const { buildSelector } = await import('../src/core-host.mjs');
  const { MusicStore } = await import('../src/storage.mjs');
  const { importSeedTracks } = await import('../src/environment.mjs');
  const { initializeAgentPreferences } = await import('../src/taste.mjs');

  const make = () => {
    const store = new MusicStore();
    const tracks = ['1', '2', '3'].map((id) => ({ provider: 'netease', providerTrackId: id, title: `N${id}`, artist: 'A' }));
    importSeedTracks({ store, provider: 'netease', source: 'recent', requested: 3, tracks });
    initializeAgentPreferences({ store, seed: 777, now: 1 });
    return { store, tracks };
  };

  const first = make();
  const second = make();
  try {
    const at = Date.parse('2026-09-27T12:00:00+08:00');
    const sequence = (store, tracks) => {
      const selector = buildSelector({ store, now: () => at });
      return Array.from({ length: 8 }, () => selector.decide({ discoveryRate: 0, at }).track.providerTrackId);
    };
    assert.deepEqual(sequence(first.store, first.tracks), sequence(second.store, second.tracks),
      'two stores with the same seed must select identically');
  } finally {
    first.store.close();
    second.store.close();
  }
});

test('a session event may select autonomously and never invents work context', async () => {
  const out = collector();
  // The fixed-candidate queue is the Phase 1 entry point; it is a separate,
  // explicit mode from selecting out of the user's environment.
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake', selectionMode: 'queue' });
  try {
    await host.start();
    await host.handle({ id: 'q', type: 'setQueue', tracks: [track] });

    // A freshly started core is paused, and autonomy must respect that.
    await host.handle({ id: 'start', type: 'session-event', name: 'turn/start', sessionId: 'session-1' });
    assert.equal(out.messages.at(-1).selected, false, 'turn/start must not start music by itself');
    assert.equal(out.messages.at(-1).kind, 'session_start');
    assert.equal(out.messages.at(-1).snapshot.current, null, 'a paused core must not pick a track');

    // An event that carries no session cannot start music: the core cannot tell
    // whose context it belongs to, and guessing would let sessions interfere.
    await host.handle({ id: 'no-session', type: 'session-event', name: 'turn/end' });
    assert.equal(out.messages.at(-1).autonomy.allowed, false);
    assert.match(out.messages.at(-1).autonomy.reason, /no session id/);
    assert.equal(out.messages.at(-1).selected, false);

    // Only an explicit user choice lifts the pause.
    await host.handle({ id: 'self', type: 'command', command: { type: 'chooseSelf', commandId: 'c1' } });
    assert.equal(out.messages.at(-1).ok, true);

    await host.handle({ id: 'end', type: 'session-event', name: 'turn/end', sessionId: 'session-1' });
    assert.equal(out.messages.at(-1).kind, 'turn_end');

    await host.handle({ id: 'unknown', type: 'session-event', name: 'mystery/event', sessionId: 'session-1' });
    assert.equal(out.messages.at(-1).kind, 'unknown');
    assert.equal(out.messages.at(-1).selected, false);
  } finally {
    await host.close();
  }
});

test('an unimplemented platform is reported as unavailable instead of an empty result', async () => {
  const out = collector();
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake', providerRegistry: new ProviderRegistry({}) });
  try {
    await host.start();
    await host.handle({ id: 'a', type: 'account', provider: 'netease' });
    const answer = out.messages.at(-1);
    assert.equal(answer.account.status, 'unavailable');
    assert.equal(answer.capabilities.seed.status, 'unavailable');
    assert.ok(answer.capabilities.seed.reason, 'the reason must be explicit');
  } finally {
    await host.close();
  }
});

test('publishes state changes without being polled, and a restart comes back paused', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-host-restart-'));
  const dbPath = join(directory, 'host.sqlite');
  const out = collector();
  const provider = new FakeProvider();
  provider.set(track, 'fake:handle');
  const host = createCoreHost({
    output: out.stream, playbackMode: 'fake', provider, dbPath, stateIntervalMs: 20,
  });
  try {
    await host.start();
    await host.handle({ id: 'play', type: 'command', command: { type: 'requestTrack', track, commandId: 'c1' } });
    await delay(120);
    const pushed = out.messages.filter((m) => m.type === 'state');
    assert.ok(pushed.length >= 1, 'state must be pushed to the owner, not only returned');
    assert.equal(host.playback.playing, true);

    await host.handle({ id: 'bye', type: 'shutdown' });
    assert.equal(host.playback.playing, false, 'shutdown must stop playback');
  } finally {
    await host.close();
  }

  // Reopening the same database must restore the track paused, not resume it.
  const second = createCoreHost({ output: collector().stream, playbackMode: 'fake', provider, dbPath });
  try {
    await second.start();
    const snapshot = second.snapshot();
    assert.equal(snapshot.paused, true, 'a restart must come back paused');
    assert.equal(snapshot.current?.track.providerTrackId, 'h1', 'the track itself is retained');
    assert.equal(second.playback.playing, false, 'a restart must not resume audio by itself');
  } finally {
    await second.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('spawned as a process it serves the plugin path and exits cleanly on shutdown', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-core-'));
  const dbPath = join(directory, 'core.sqlite');
  const child = spawn(process.execPath, [join(root, 'bin', 'fishfm-core.mjs'), '--db', dbPath, '--playback', 'fake', '--provider', 'fake'], {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  const messages = [];
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (let index; (index = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) messages.push(JSON.parse(line));
    }
  });
  child.stderr.resume();
  const waitFor = async (predicate, what) => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (predicate()) return true;
      await delay(20);
    }
    throw new Error(`Timed out waiting for ${what}`);
  };
  const sendLine = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);

  try {
    await waitFor(() => messages.some((m) => m.type === 'ready'), 'ready');
    sendLine({ id: 'q', type: 'setQueue', tracks: [track] });
    await waitFor(() => messages.some((m) => m.id === 'q'), 'queue result');
    sendLine({ id: 'n', type: 'command', command: { type: 'next', commandId: 'c1' } });
    await waitFor(() => messages.some((m) => m.id === 'n'), 'next result');
    const next = messages.find((m) => m.id === 'n');
    assert.equal(next.snapshot.current.track.providerTrackId, 'h1');

    sendLine({ id: 'bye', type: 'shutdown' });
    await waitFor(() => messages.some((m) => m.id === 'bye'), 'shutdown result');
    // The child may already be gone by now; check before attaching a listener.
    const code = child.exitCode !== null
      ? child.exitCode
      : await new Promise((r) => child.once('exit', r));
    assert.equal(code, 0, 'the core must exit cleanly when its owner stops it');

    // The database the plugin pointed at must have been written.
    const { existsSync } = await import('node:fs');
    assert.equal(existsSync(dbPath), true, 'the core must persist to the configured database');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolveExit => child.once('exit', resolveExit));
      child.kill();
      await exited;
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

test('persona and insights polls reuse cached profile facts until invalidation', async t => {
  const out = collector();
  const store = new MusicStore();
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake', provider: new FakeProvider(), store });
  await host.start();
  const heavy = /FROM (listen_history|agent_preferences|tracks|growth_jobs|music_model_calls)/i;
  const profileBuild = /SELECT track_key,title,provider,artists_json FROM tracks|SELECT track_key,ended_at FROM listen_history/;
  let heavyQueries = 0;
  let buildQueries = 0;
  const original = store.db.prepare.bind(store.db);
  store.db.prepare = sql => {
    if (heavy.test(sql)) heavyQueries += 1;
    if (profileBuild.test(sql)) buildQueries += 1;
    return original(sql);
  };
  const readLast = () => out.messages.filter(m => m.type === 'result').at(-1);
  try {
    await host.handle({ id: 'p1', type: 'persona' });
    await host.handle({ id: 'i1', type: 'insights' });
    const first = heavyQueries;
    // UI 每 ~2 秒轮询一次：重复请求必须命中缓存，而不是重算画像。
    await host.handle({ id: 'p2', type: 'persona' });
    await host.handle({ id: 'i2', type: 'insights' });
    assert.ok(heavyQueries - first <= 4, `轮询不应重算画像（多了 ${heavyQueries - first} 次重查询）`);
    // 命令使缓存失效：新的探索率立即进入事实包。
    await host.handle({ id: 'cmd', type: 'command', command: { type: 'setDiscoveryRate', value: 0.5, commandId: 'c1' } });
    await host.handle({ id: 'p3', type: 'persona' });
    assert.equal(readLast().persona.facts.exploration, 50, '命令后缓存失效，新设置立即反映');
    // 导入使缓存失效：画像立即包含新偏好。
    await host.handle({ id: 'i3', type: 'insights' });
    const before = readLast().insights.profile.tracks.length;
    await host.handle({ id: 'imp', type: 'import', provider: 'netease', source: 'recent', requested: 1, tracks: [track] });
    await host.handle({ id: 'i4', type: 'insights' });
    assert.ok(readLast().insights.profile.tracks.length > before, '导入后画像立即反映新偏好');

    await host.handle({ id: 'play-profile-track', type: 'command', command: { type: 'requestTrack', track } });
    await host.core.waitForIdle();
    assert.equal(host.snapshot().status, 'playing');
    const { playInstanceId } = host.snapshot().current;
    await host.handle({ id: 'warm-profile', type: 'insights' });
    assert.ok(buildQueries > 0);
    const commands = [{ type: 'pause' }, { type: 'seek', playInstanceId, positionMs: 300 }];
    for (const command of commands) await t.test(`${command.type} keeps the profile and track graph cached`, async () => {
      const beforeCommand = buildQueries;
      await host.handle({ id: command.type, type: 'command', command });
      assert.equal(readLast().ok, true);
      await host.core.waitForIdle();
      assert.equal(host.snapshot().paused, true);
      if (command.type === 'seek') assert.equal(host.snapshot().current.positionMs, command.positionMs);
      await host.handle({ id: `read-after-${command.type}`, type: 'insights' });
      assert.equal(readLast().ok, true);
      assert.equal(buildQueries, beforeCommand);
    });
  } finally {
    store.db.prepare = original;
    await host.close();
    store.close();
  }
});


test('library validation distinguishes Core instances, playback platforms and metadata from recommendation keys', async () => {
  const store = new MusicStore();
  const out = collector();
  let host;
  const start = async () => {
    host = createCoreHost({ store, playbackMode: 'fake', output: out.stream });
    await host.start();
  };
  const request = async message => {
    await host.handle({ ...message, id: 'page-revision' });
    const reply = out.messages.findLast(row => row.id === 'page-revision');
    assert.ok(reply.ok, reply.error?.message);
    return reply;
  };
  const stamp = async () => (await request({ type: 'snapshot', includeLibraryRevision: true })).libraryRevision;
  try {
    await start();
    const old = { provider: 'netease', providerTrackId: 'legacy', title: 'Old' };
    const qq = { provider: 'qq', providerTrackId: '12', title: 'QQ' };
    store.addEnvironmentEntry({ track: old, source: 'liked' }, 0);
    store.upsertTrack(qq, 1);
    store.addEnvironmentEntry({ track: qq, source: 'liked' }, 1);
    const partial = (await request({ type: 'library' })).library;
    assert.equal(partial.total, 2);
    assert.equal(partial.matched, 1, 'orphaned import keys are not searchable');
    const references = store.referenceRevision();
    store.upsertTrack(old, 2);
    const updated = await stamp();
    assert.notEqual(updated, partial.revision);
    assert.equal(store.referenceRevision(), references);
    store.upsertTrack({ ...old, title: 'Renamed' }, 3);
    assert.notEqual(await stamp(), updated);
    const previous = await stamp();
    store.setSetting('playback_source_v1', { version: 1, provider: 'qq', revision: 1 });
    const page = (await request({ type: 'library', query: 'Renamed' })).library;
    assert.equal(page.tracks[0].provider, 'netease');
    assert.equal(page.firstTrack.provider, 'qq', 'manual play must use the right platform despite search');
    assert.equal(page.revision, await stamp());
    assert.notEqual(page.revision, previous);
    await host.close();
    await start();
    assert.notEqual(await stamp(), page.revision);
    const original = store.libraryRevision;
    store.libraryRevision = () => { throw new Error('failed optional read'); };
    assert.equal(await stamp(), undefined);
    const fallback = (await request({ type: 'library', query: 'Renamed' })).library;
    assert.equal(fallback.matched, 1);
    assert.equal(fallback.revision, undefined);
    store.libraryRevision = original;
  } finally { await host?.close(); store.close(); }
});

test('library pages and literal searches cover every imported track and clamp after clearing', async () => {
  const out = collector();
  const host = createCoreHost({ output: out.stream, playbackMode: 'fake' });
  const request = async data => { await host.handle({ id: 'library-review', ...data }); return out.messages.findLast(row => row.id === 'library-review'); };
  try {
    await host.start();
    for (let batch = 0; batch < 2; batch++) await request({ type: 'import', provider: 'netease', source: 'playlist', tracks:
      Array.from({ length: 200 }, (_, i) => ({ ...track, providerTrackId: String(batch * 200 + i).padStart(3, '0'),
        title: batch === 1 && i === 199 ? "末页 100%_ O'Reilly" : `Song ${batch * 200 + i}`, artist: 'TEST Artist' })) });
    const seen = new Set();
    for (let offset = 0; offset < 400; offset += 12) {
      const { library } = await request({ type: 'library', offset });
      assert.equal(library.total, 400); assert.equal(library.matched, 400);
      assert.ok(library.tracks.length <= 12);
      library.tracks.forEach(t => seen.add(t.providerTrackId));
    }
    assert.equal(seen.size, 400);
    for (const query of ['100%_', "O'Reilly", '末页', '399']) {
      const { library } = await request({ type: 'library', query });
      assert.equal(library.matched, 1); assert.equal(library.tracks[0].providerTrackId, '399');
    }
    assert.equal((await request({ type: 'library', query: 'test artist' })).library.matched, 400);
    assert.equal((await request({ type: 'library', offset: 900 })).library.offset, 396);
    const empty = (await request({ type: 'library', query: 'missing', offset: 396 })).library;
    assert.equal(empty.offset, 0); assert.equal(empty.matched, 0); assert.equal(empty.firstTrack.providerTrackId, '000');
    for (const invalid of [{ offset: -1 }, { limit: 101 }, { query: 'x'.repeat(201) }, { offset: 1.5 }])
      assert.equal((await request({ type: 'library', ...invalid })).error.code, 'invalid_command');
    await request({ type: 'command', command: { type: 'resetLibrary', value: { clearFeedback: false } } });
    const cleared = (await request({ type: 'library', offset: 396 })).library;
    assert.equal(cleared.total, 0); assert.equal(cleared.offset, 0); assert.equal(cleared.firstTrack, null);
  } finally { await host.close(); }
});

test('shutdown aborts in-flight platform import/search/playlists and exits within bounded drain timeout', async () => {
  const store = new MusicStore();
  const seenSignals = [];
  let importStarted;
  const reachedImport = new Promise((resolve) => { importStarted = resolve; });
  const adapter = {
    getAccount: () => ({ status: 'authorized', accountId: '1' }),
    getCapabilities: () => ({}),
    getSeedTracks: ({ signal }) => {
      seenSignals.push({ op: 'import', signal });
      importStarted();
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'cancelled' })), { once: true });
      });
    },
    search: (_query, { signal }) => {
      seenSignals.push({ op: 'search', signal });
      // Deliberately ignore abort to verify drainTimeoutMs bounds runCoreHost exit.
      return new Promise(() => {});
    },
    getUserPlaylists: ({ signal }) => {
      seenSignals.push({ op: 'playlists', signal });
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'cancelled' })), { once: true });
      });
    },
  };
  const registry = new ProviderRegistry({ providers: { netease: adapter } });
  const facade = createProviderFacade({ registry, store });
  const input = new PassThrough();
  const out = collector();
  const runningHost = runCoreHost({
    input,
    output: out.stream,
    store,
    providerRegistry: registry,
    platformsFacade: facade,
    playbackMode: 'fake',
    drainTimeoutMs: 150,
  });
  try {
    await new Promise((resolve) => {
      const check = () => out.messages.some((m) => m.type === 'ready') ? resolve() : setTimeout(check, 10);
      check();
    });
    input.write(`${JSON.stringify({ id: 'imp', type: 'import-platform', provider: 'netease' })}\n`);
    await reachedImport;
    input.write(`${JSON.stringify({ id: 'srch', type: 'search', provider: 'netease', query: 'slow' })}\n`);
    input.write(`${JSON.stringify({ id: 'pls', type: 'playlists', provider: 'netease' })}\n`);
    await delay(20);
    const began = performance.now();
    input.write(`${JSON.stringify({ id: 'bye', type: 'shutdown' })}\n`);
    await runningHost;
    const elapsed = performance.now() - began;
    assert.ok(elapsed < 1200, `shutdown should finish quickly even with hung requests, took ${Math.round(elapsed)}ms`);
    assert.ok(seenSignals.some((entry) => entry.op === 'import' && entry.signal?.aborted === true));
  } finally {
    input.end();
    store.close();
  }
});
