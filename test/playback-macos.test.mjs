import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { writeTone } from '../scripts/make-tone.mjs';
import { MusicCore } from '../src/core.mjs';
import { FakeProvider } from '../src/fakes.mjs';
import { MusicStore } from '../src/storage.mjs';
import { macBackend } from '../src/playback/backends.mjs';
import { PlaybackService } from '../src/playback/service.mjs';
import { PlaybackSupervisor } from '../src/playback/supervisor.mjs';
import { pipePath } from '../src/playback/transport.mjs';

const native = { skip: process.platform !== 'darwin' || process.env.FISHFM_TEST_REAL_AUDIO === '0', timeout: 60000 };
async function until(condition) {
  const end = Date.now() + 7000;
  while (!condition()) {
    assert.ok(Date.now() < end, 'Timed out waiting for the native audio host');
    await delay(40);
  }
}

function setup(t, { ownerPid, env = {} } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'feiyufm-mac-'));
  const backend = macBackend({ env });
  backend.env = { DSH_HOME: directory };
  const supervisor = new PlaybackSupervisor({ backend, ownerPid, startupTimeoutMs: 40000 });
  const service = new PlaybackService({ supervisor });
  const events = [];
  service.onEvent(event => events.push(event));
  t.after(async () => {
    await service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const path = join(directory, '静音 sample.wav');
  writeTone({ path, seconds: 10, amplitude: 0 });
  return { service, supervisor, events, path };
}

test('AVFoundation stages HTTP media, counts progress and swaps only the matching muted standby', native, async t => {
  const { service, supervisor, events, path } = setup(t);
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    res.writeHead(200, { 'content-type': 'audio/wav' });
    res.end(readFileSync(path));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const a = { handle: origin + '/a.wav' }, b = { handle: origin + '/b.wav' };
  const opened = await service.load({ resource: a, playInstanceId: 'a', version: 1, volume: 0.25, muted: true, autoplay: true });
  assert.equal(opened.playing, true);
  assert.equal(supervisor.hello.backend, 'avfoundation');
  assert.equal(supervisor.child.pid, supervisor.hello.pid, 'Core must own the native process directly');
  assert.ok(service.supportsAutoplay() && service.supportsReuseSwitch() && service.supportsPreload());
  const first = await service.hostSnapshot();
  assert.equal(first.muted, true);
  assert.equal(first.volume, 0.25);
  assert.ok(existsSync(first.resource));
  assert.equal(statSync(pipePath(supervisor.pipeName)).mode & 0o777, 0o600);
  await until(() => events.some(e => e.type === 'progress' && e.positionMs >= 1800));
  const progress = events.filter(e => e.type === 'progress');
  assert.ok(progress.reduce((sum, e) => sum + e.effectiveDeltaMs, 0) >= progress.at(-1).positionMs * 0.8);
  assert.equal((await service.preload({ resource: b, version: 1 })).preloaded, true);
  const cancelled = service._preload.media.handle;
  await service.pause({ version: 2 });
  const paused = await service.hostSnapshot();
  assert.equal(paused.status, 'paused');
  await until(() => !existsSync(cancelled));
  await service.setVolume({ volume: 0.5, muted: false });
  await delay(250);
  const adjusted = await service.hostSnapshot();
  assert.equal(adjusted.positionMs, paused.positionMs);
  assert.equal(adjusted.volume, 0.5);
  assert.equal(adjusted.muted, false);
  assert.equal(adjusted.status, 'paused');
  await service.play({ playInstanceId: 'a', version: 3 });
  await service.preload({ resource: b, version: 3 });
  assert.ok(service.isPreloaded(b) && !service.isPreloaded(a));
  const standby = service._preload.media.handle;
  assert.equal((await service.hostSnapshot()).playInstanceId, 'a');
  const switched = await service.load({ resource: b, playInstanceId: 'b', version: 4, muted: true, autoplay: true, usePreload: true });
  assert.ok(switched.playing && switched.preloaded);
  await until(() => events.some(e => e.type === 'started' && e.playInstanceId === 'b'));
  const active = await service.hostSnapshot();
  assert.equal(active.muted, true);
  assert.equal(active.volume, 0.5);
  assert.equal(active.resource, standby);
  assert.deepEqual(requests, ['/a.wav', '/b.wav', '/b.wav']);
  assert.equal(existsSync(first.resource), false);
  await service.stop({ version: 5 });
  assert.equal(existsSync(standby), false);
  assert.equal((await service.hostSnapshot()).status, 'idle');
});

test('AVFoundation honors a zero diagnostic volume and exits with its owner, removing the socket', native, async t => {
  const owner = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] });
  t.after(() => owner.stdin.end());
  const { supervisor, service, path } = setup(t, { ownerPid: owner.pid, env: { FISHFM_PLAYBACK_VOLUME: '0' } });
  await service.load({ resource: { handle: path }, playInstanceId: 'orphan', version: 1, volume: 0.8, autoplay: true });
  const pid = supervisor.pid;
  assert.equal((await service.hostSnapshot()).volume, 0);
  // Simulate a dead Core: there is no live service to start a recovery.
  supervisor.onHostClose = () => {};
  const exited = once(owner, 'exit');
  owner.stdin.end();
  await exited;
  await until(() => !supervisor.alive && !existsSync(pipePath(supervisor.pipeName)));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});

test('Core resumes the same listen after an unexpected AVFoundation helper exit', native, async t => {
  const { supervisor, service, path } = setup(t, { env: { FISHFM_PLAYBACK_VOLUME: '0' } });
  const store = new MusicStore();
  const provider = new FakeProvider();
  const track = { provider: 'netease', providerTrackId: 'mac-recovery', title: 'Silent', durationMs: 10000 };
  provider.set(track, path);
  const core = new MusicCore({ store, provider, playback: service });
  service.onEvent(event => core.onPlaybackEvent(event));
  t.after(async () => { await core.waitForIdle(); store.close(); });
  await supervisor.ensureHost();
  core.dispatch({ type: 'requestTrack', track, commandId: 'mac-recovery' });
  await until(() => core.snapshot().current?.positionMs > 300);
  const before = core.snapshot().current;
  const pid = supervisor.hello.pid;
  assert.equal(supervisor.hello.backend, 'avfoundation');
  process.kill(pid, 'SIGTERM');
  await until(() => supervisor.pid !== pid && core.snapshot().status === 'playing'
    && core.snapshot().current?.recoveryAttempts === 1 && core.snapshot().current.positionMs > before.positionMs);
  assert.equal(core.snapshot().current.playInstanceId, before.playInstanceId);
  assert.equal(provider.calls.length, 2);
  assert.equal(store.getHistory(before.playInstanceId), null);
});

test('disposing during cold compilation cancels the compiler and prevents a late native spawn', native, async t => {
  const { supervisor } = setup(t);
  const dir = supervisor.backend.env.DSH_HOME;
  const compiler = join(dir, 'slow-compiler');
  const marker = join(dir, 'compiler-pid');
  writeFileSync(compiler, '#!/bin/sh\necho $$ > "$DSH_HOME/compiler-pid"\nexec /bin/sleep 10\n', { mode: 0o700 });
  supervisor.backend.env.FISHFM_SWIFTC = compiler;
  const pending = assert.rejects(supervisor.ensureHost(), { code: 'host_unavailable' });
  await until(() => existsSync(marker) && readFileSync(marker, 'utf8').trim());
  const pid = Number(readFileSync(marker, 'utf8'));
  await supervisor.dispose();
  await pending;
  await until(() => {
    try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; }
  });
  assert.equal(supervisor.spawnCount, 0);
});
