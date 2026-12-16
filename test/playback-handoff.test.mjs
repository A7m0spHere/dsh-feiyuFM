import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { access, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { MusicCore } from '../src/core.mjs';
import { MusicStore } from '../src/storage.mjs';
import { FakeClock, FakeProvider } from '../src/fakes.mjs';
import { trackId } from '../src/contracts.mjs';
import { MediaDownloads } from '../src/playback/media-download.mjs';
import { PlaybackService } from '../src/playback/service.mjs';

const [a, b, c] = ['A', 'B', 'C'].map(title => ({ title, provider: 'netease', providerTrackId: title, durationMs: 180000 }));
async function until(check, message) {
  const deadline = Date.now() + 4000;
  while (!check()) {
    if (Date.now() >= deadline) assert.fail(message);
    await delay(5);
  }
}

// Hold B at an exact byte count. A second GET returns different bytes so a
// restarted transfer cannot masquerade as a successful swap.
async function preparingB(t, percent, { opening, downloadTimeoutMs, replaceReady = false } = {}) {
  const requests = [], loads = [], logs = [], bytes = Buffer.alloc(10000, 'B');
  const cut = bytes.length * percent / 100;
  let pending;
  const server = createServer((req, res) => {
    requests.push(req.url);
    if (req.url === '/B' && !pending) {
      pending = res;
      res.writeHead(200, { 'content-length': bytes.length });
      if (percent === 100) res.end(bytes);
      else res.write(bytes.subarray(0, cut));
    } else res.end(req.url.startsWith('/B') ? 'replacement' : req.url.slice(1));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const store = new MusicStore(), clock = new FakeClock(), provider = new FakeProvider();
  for (const track of [a, c]) provider.set(track, origin + '/' + track.title);
  provider.resources.set(trackId(b), { handle: origin + '/B', expiresAt: clock.now() + 90000 });
  const supervisor = {
    connected: true, generation: 1, hello: { capabilities: { preload: true, reuseSwitch: true, autoplay: true, seekInPlace: true } },
    async request(command) {
      if (opening && command.type === 'preload') return opening.promise;
      if (command.type === 'load') loads.push({ ...command, body: await readFile(command.resource) });
      return { positionMs: 0, playing: command.type === 'load', preloaded: command.type === 'preload' || command.usePreload === true };
    },
    async dispose() {},
  };
  const onLog = event => logs.push(event);
  const media = new MediaDownloads({ onLog });
  const playback = new PlaybackService({ supervisor, mediaDownloads: media, onLog, downloadTimeoutMs });
  const loading = new Set();
  const core = new MusicCore({ store, clock, provider, playback, prefetchDelayMs: 60000,
    onLog: event => { onLog(event); if (event.type === 'load-start') loading.add(event.playInstanceId); } });
  playback.onEvent(event => core.onPlaybackEvent(event));
  let id = 0, preparation;
  const send = (type, extra = {}) => core.dispatch({ type, commandId: `switch-${++id}`, ...extra });
  const event = (name, source) => supervisor.onMessage({
    type: 'event', event: name, playInstanceId: source.playInstanceId, version: source.version,
  });
  t.after(async () => {
    core._invalidate();
    server.closeAllConnections();
    await Promise.all([preparation, core.waitForIdle(), new Promise(resolve => server.close(resolve))]);
    await playback.close();
    store.close();
  });
  send('requestTrack', { track: a });
  await core.waitForIdle();
  event('started', loads[0]);
  if (replaceReady) {
    core.setQueue([c]);
    await core._prefetchNext();
    assert.equal(playback.state().preloadStatus, 'ready');
  }
  core.setQueue([b]);
  if (replaceReady) {
    send('seek', { playInstanceId: loads[0].playInstanceId, positionMs: 3000 });
    await core.waitForIdle();
  }
  preparation = core._prefetchNext();
  if (opening) await until(() => playback._preload?.media, 'standby did not start opening');
  else if (percent === 100) await preparation;
  else await until(() => [...media.entries].some(entry => entry.receivedBytes === cut), 'B never reached the requested byte count');
  return { core, provider, clock, media, requests, loads, loading, send, event, preparation, pending, origin, bytes,
    logs, playback, supervisor,
    finish: () => pending.end(bytes.subarray(cut)) };
}

for (const [percent, action] of [[30, 'next'], [80, 'next'], [80, 'ended'], [100, 'next']]) {
  test(`${action} at ${percent}% consumes one download and starts only the selected instance`, async t => {
    const h = await preparingB(t, percent);
    if (action === 'ended') h.event('ended', h.loads[0]);
    else h.send('next');
    if (percent !== 100) h.finish();
    await Promise.all([h.preparation, h.core.waitForIdle()]);
    assert.deepEqual(h.requests, ['/A', '/B']);
    assert.equal(h.provider.calls.filter(call => call.key === trackId(b)).length, 1);
    assert.equal(h.loads.length, 2);
    assert.deepEqual(h.loads[1].body, h.bytes);
    assert.equal(h.loads[1].playInstanceId, h.core.snapshot().current.playInstanceId);
    h.event('started', h.loads[1]);
    assert.equal(h.core.snapshot().status, 'playing');
    const handoff = h.logs.find(e => e.type === 'media-handoff');
    assert.equal(handoff.playInstanceId, h.loads[1].playInstanceId);
    assert.equal(handoff.phase, percent === 100 ? 'ready' : 'downloading');
    const completed = h.logs.filter(e => e.type === 'media-download' && e.phase === 'complete');
    assert.equal(completed[0].playInstanceId, h.loads[0].playInstanceId);
    assert.equal(completed[0].version, h.loads[0].version);
    assert.equal(completed[1].traceId, handoff.traceId);
    assert.equal(completed[1].background, true);
    assert.equal(completed[1].version, h.loads[0].version);
    assert.equal(handoff.version, h.loads[1].version);
    const stages = h.logs.filter(e => e.type === 'playback-stage' && e.playInstanceId === handoff.playInstanceId);
    for (const phase of ['resolve', 'load']) {
      const stage = stages.find(e => e.phase === phase);
      assert.equal(stage?.version, h.loads[1].version);
      assert.equal(stage.status, 'ok');
    }
    assert.ok(h.logs.find(e => e.type === 'started' && e.playInstanceId === handoff.playInstanceId).durationMs >= 0);
    await access(h.loads[1].resource);
    h.core.resetAccountPlayback();
    await h.core.waitForIdle();
    await assert.rejects(access(h.loads[1].resource), { code: 'ENOENT' });
  });
}

test('next claims the replacement download after a seek changes the standby target', async t => {
  const h = await preparingB(t, 80, { replaceReady: true });
  h.send('next');
  h.finish();
  await Promise.all([h.preparation, h.core.waitForIdle()]);
  assert.deepEqual(h.requests, ['/A', '/C', '/B']);
  assert.deepEqual(h.loads[1].body, h.bytes);
  assert.ok(h.logs.some(e => e.type === 'media-handoff' && e.playInstanceId === h.loads[1].playInstanceId));
});

for (const [action, value] of [['setHumanPlayback', false], ['setMode', 'silent']]) {
  test(`${action} before next keeps the background response alive`, async t => {
    const h = await preparingB(t, 80);
    h.send(action, { value });
    await h.core.waitForIdle();
    assert.equal(h.playback.muted, true);
    h.send('next');
    h.finish();
    await Promise.all([h.preparation, h.core.waitForIdle()]);
    assert.deepEqual(h.requests, ['/A', '/B']);
    assert.deepEqual(h.loads[1].body, h.bytes);
    assert.equal(h.loads[1].muted, true);
  });
}

for (const [action, value, muted] of [['setHumanPlayback', false, true], ['setMode', 'silent', true], ['setMode', 'normal', false]]) {
  test(`${action}(${value}) updates output without restarting a claimed download`, async t => {
    const h = await preparingB(t, 80);
    if (!muted) h.send('setVolume', { value: 0 });
    const selected = h.send('next');
    await until(() => h.logs.some(e => e.type === 'media-handoff' && e.phase === 'downloading'), 'B was not claimed');
    assert.equal(h.playback.muted, !muted);
    h.send(action, { value });
    h.finish();
    await Promise.all([h.preparation, h.core.waitForIdle()]);
    assert.deepEqual(h.requests, ['/A', '/B']);
    assert.equal(h.loads.length, 2);
    assert.equal(h.loads[1].playInstanceId, selected.current.playInstanceId);
    assert.equal(h.loads[1].version, selected.commandVersion);
    assert.equal(h.loads[1].muted, muted);
    h.event('started', h.loads[1]);
    assert.equal(h.core.snapshot().status, 'playing');
  });
}

test('a completed file transfers while standby open is still pending; a late answer cannot reclaim it', async t => {
  const opening = Promise.withResolvers();
  const h = await preparingB(t, 100, { opening });
  const local = h.playback._preload.media.handle;
  h.send('next');
  await h.core.waitForIdle();
  opening.resolve({ preloaded: true });
  await h.preparation;
  assert.deepEqual(h.requests, ['/A', '/B']);
  assert.equal(h.loads[1].resource, local);
  assert.equal(h.playback.state().preloadStatus, 'idle');
  assert.ok(h.logs.some(e => e.type === 'media-handoff' && e.phase === 'opening'));
  await access(local);
});

test('pause during the old host stop releases both the old file and the claimed download', async t => {
  const h = await preparingB(t, 80);
  const stop = Promise.withResolvers(), entered = Promise.withResolvers();
  const request = h.supervisor.request.bind(h.supervisor);
  h.supervisor.request = async command => {
    if (command.type !== 'stop') return request(command);
    entered.resolve();
    return stop.promise;
  };
  h.send('next');
  await entered.promise;
  h.send('pause');
  stop.resolve({});
  await Promise.all([h.core.waitForIdle(), h.preparation]);
  assert.equal(h.media.entries.size, 0);
  assert.equal(h.playback.active, null);
  assert.equal(h.core.snapshot().paused, true);
  assert.equal(h.loads.length, 1);
});

test('the host open inherits only the remaining preload budget, even after a volume change', async t => {
  const h = await preparingB(t, 30, { downloadTimeoutMs: 3000 });
  await delay(40);
  const selected = h.send('next');
  await until(() => h.loading.has(selected.current.playInstanceId), 'foreground did not claim B');
  h.send('setVolume', { value: 0.61 });
  h.finish();
  await Promise.all([h.preparation, h.core.waitForIdle()]);
  const elapsed = h.logs.find(e => e.type === 'media-handoff').durationMs;
  assert.ok(elapsed >= 30);
  assert.ok(h.loads[1].openTimeoutMs > 0 && h.loads[1].openTimeoutMs <= 3000 - elapsed + 2);
  assert.equal(h.loads[1].volume, 0.61);
  assert.deepEqual(h.requests, ['/A', '/B']);
});

test('foreground stop failure relinquishes the in-flight response without opening B', async t => {
  const h = await preparingB(t, 80);
  const request = h.supervisor.request.bind(h.supervisor);
  h.supervisor.request = async command => {
    if (command.type === 'stop') throw new Error('stop failed');
    return request(command);
  };
  const selected = h.send('next');
  await Promise.all([h.preparation, h.core.waitForIdle()]);
  await until(() => h.pending.destroyed, 'failed stop left B downloading');
  const failed = h.logs.find(e => e.type === 'playback-error');
  assert.equal(failed.version, selected.commandVersion);
  assert.ok(h.logs.some(e => e.type === 'playback-stage' && e.phase === 'load'
    && e.version === failed.version && e.status === 'error'));
  assert.equal(h.loads.length, 1);
  assert.equal(h.media.entries.size, 1, 'only the original host file may remain');
});

for (const action of ['pause', 'next', 'resetAccountPlayback']) {
  test(`${action} cancels the transferred response and rejects a late start`, async t => {
    const h = await preparingB(t, 80);
    const selected = h.send('next');
    await until(() => h.loading.has(selected.current.playInstanceId), 'foreground load never started');
    if (action === 'resetAccountPlayback') h.core.resetAccountPlayback();
    else {
      if (action === 'next') h.core.setQueue([c]);
      h.send(action);
    }
    await until(() => h.pending.destroyed, 'the server is still sending B');
    await Promise.all([h.preparation, h.core.waitForIdle()]);
    h.event('started', { playInstanceId: selected.current.playInstanceId, version: selected.commandVersion });
    assert.deepEqual(h.requests, action === 'next' ? ['/A', '/B', '/C'] : ['/A', '/B']);
    assert.equal(h.loads.some(load => load.playInstanceId === selected.current.playInstanceId), false);
    const cancelled = h.logs.find(e => e.type === 'playback-stage' && e.phase === 'load'
      && e.playInstanceId === selected.current.playInstanceId);
    assert.equal(cancelled.version, selected.commandVersion);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(h.core.snapshot().current?.track.title, action === 'next' ? 'C' : action === 'pause' ? 'B' : undefined);
    assert.equal(h.core.snapshot().paused, action !== 'next');
    assert.equal(h.media.entries.size, action === 'next' ? 1 : 0);
  });
}

for (const change of ['account context', 'expired URL', 'host generation']) {
  test(`a changed ${change} cannot inherit the partial media`, async t => {
    const h = await preparingB(t, 30);
    if (change === 'account context') h.provider.resourceContext = () => 'new-account';
    else if (change === 'host generation') h.supervisor.generation++;
    else {
      h.clock.advance(91000);
      h.provider.set(b, h.origin + '/B-new');
    }
    h.send('next');
    h.finish();
    await Promise.all([h.preparation, h.core.waitForIdle()]);
    assert.deepEqual(h.requests, ['/A', '/B', change === 'expired URL' ? '/B-new' : '/B']);
    assert.equal(h.loads.length, 2);
    assert.equal(h.loads[1].body.toString(), 'replacement');
    assert.equal(h.media.entries.size, 1);
  });
}
