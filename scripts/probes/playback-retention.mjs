// Offline native playback, temporary Core database and loopback WAV only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createCoreHost } from '../../src/core-host.mjs';
import { createRuntimeEvidence } from '../../src/runtime/evidence.mjs';
import { ensureMacHelper } from '../../src/runtime/macos-helper.mjs';
import { writeTone } from '../make-tone.mjs';

const [mode = 'swap', rawCount = '120', rawHold = '0'] = process.argv.slice(2);
const count = Number(rawCount), hold = Number(rawHold);
assert.ok(process.platform === 'darwin' && global.gc && ['swap', 'direct'].includes(mode));
assert.ok(Number.isSafeInteger(count) && count >= 0 && Number.isSafeInteger(hold) && hold >= 0);
const root = mkdtempSync(join(tmpdir(), 'fishfm-retention-'));
process.env.DSH_HOME = root;
process.env.FISHFM_PLAYBACK_VOLUME = '0';
const path = join(root, 'silent.wav');
let host, evidence, requests = 0, starts = 0, swaps = 0;
const server = createServer((_request, response) => {
  requests++;
  response.writeHead(200, { 'content-length': statSync(path).size });
  createReadStream(path).pipe(response);
});
const log = row => console.log(JSON.stringify(row));
const mib = bytes => +(bytes / 1048576).toFixed(3);
const footprint = pid => {
  const out = execFileSync('vmmap', ['-summary', String(pid)], { encoding: 'utf8' });
  return Number(out.match(/^Physical footprint:\s*([\d.]+)M/m)[1]);
};
try {
  ensureMacHelper();
  writeTone({ path, seconds: 24, amplitude: 0 });
  const long = join(root, 'long.wav');
  if (hold) writeTone({ path: long, seconds: hold + 30, amplitude: 0, sampleRate: 16000 });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  evidence = createRuntimeEvidence({ directory: join(root, 'runtime'), mode: 'synthetic' });
  host = createCoreHost({ dbPath: join(root, 'music.sqlite'), selectionMode: 'queue',
    output: { write() {} }, provider: { async resolve(track) {
      return { handle: hold && track.providerTrackId === '0' ? long : origin + '/' + track.providerTrackId + '.wav' };
    } }, onLog(event) {
      if (event.type === 'started') starts++;
      if (event.type === 'loaded' && event.preloaded) swaps++;
      evidence.event(event);
    } });
  await host.start();
  const { core, playback } = host, supervisor = playback.supervisor;
  await supervisor.ensureHost();
  const pid = supervisor.pid, began = performance.now();
  log({ mode, count, hold, pid, node: process.versions.node });
  const track = i => ({ provider: 'netease', providerTrackId: String(i), title: 'Silent ' + i, durationMs: i === 0 && hold ? (hold + 30) * 1000 : 24000 });
  const play = async i => {
    core.dispatch({ commandId: 'request-' + i, type: 'requestTrack', track: track(i) });
    await core.waitForIdle();
    const until = performance.now() + 5000;
    while (core.state.status !== 'playing' && performance.now() < until) await delay(10);
    assert.equal(core.state.status, 'playing', core.state.lastError?.code);
    assert.equal(core.state.current.track.providerTrackId, String(i));
    assert.equal(supervisor.pid, pid);
  };
  const sample = (phase, i) => {
    global.gc(); global.gc();
    const m = process.memoryUsage();
    const nativeMiB = footprint(pid);
    log({ phase, i, seconds: +((performance.now() - began) / 1000).toFixed(1),
      positionMs: core.state.current?.positionMs, heapMiB: mib(m.heapUsed), buffersMiB: mib(m.arrayBuffers),
      nodeMiB: footprint(process.pid), nativeMiB, files: playback.mediaDownloads.entries.size,
      tasks: core.tasks.size, resolves: core.resolveInflight.size, cache: core.resourceCache.size,
      expiries: core.resourceExpiries.size, pending: supervisor.transport.pending.size, markers: supervisor.markers.length,
      diagnostics: supervisor.diagnostics.length, requests, swaps, starts });
  };
  await play(0);
  const start = performance.now();
  sample('initial', 0);
  for (let elapsed = 0; elapsed < hold;) {
    elapsed = Math.min(hold, elapsed + 30);
    await delay(Math.max(0, start + elapsed * 1000 - performance.now()));
    assert.equal(core.state.status, 'playing');
    assert.ok(core.state.current.positionMs > (elapsed - 2) * 1000);
    sample('continuous', 0);
  }
  for (let i = 1; i <= count; i++) {
    if (mode === 'swap') {
      core.setQueue([track(i)]);
      await core._prefetchNext();
      assert.equal(playback.state().preloadStatus, 'ready');
    }
    await play(i);
    if (i === 1 || i % 20 === 0 || i === count) sample('switch', i);
  }
  assert.equal(requests, count + (hold ? 0 : 1));
  assert.equal(starts, count + 1);
  assert.equal(swaps, mode === 'swap' ? count : 0);
  core.dispatch({ type: 'pause', commandId: 'pause' });
  await core.waitForIdle();
  sample('paused', count);
  await playback.stop({ version: core.state.commandVersion });
  sample('stop', count);
  await delay(15000);
  sample('settled', count);
  assert.equal(playback.mediaDownloads.entries.size, 0);
  assert.equal(supervisor.transport.pending.size, 0);
  const directory = await playback.mediaDownloads.directory;
  await host.close();
  if (directory) assert.equal(existsSync(directory), false);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  log({ closed: true });
} finally {
  await host?.close();
  evidence?.close();
  server.closeAllConnections(); server.close();
  rmSync(root, { recursive: true, force: true });
}
