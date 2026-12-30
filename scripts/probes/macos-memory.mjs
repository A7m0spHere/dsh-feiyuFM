// Offline component measurements. Run the same probe in both source trees.
// No Desktop profile, platform requests or licensed media.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { macBackend } from '../../src/playback/backends.mjs';
import { MediaDownloads } from '../../src/playback/media-download.mjs';
import { PlaybackService } from '../../src/playback/service.mjs';
import { PlaybackSupervisor } from '../../src/playback/supervisor.mjs';
import { ensureMacHelper } from '../../src/runtime/macos-helper.mjs';
import { writeTone } from '../make-tone.mjs';

assert.equal(process.platform, 'darwin');
const mib = bytes => +(bytes / 1048576).toFixed(1);
const log = data => console.log(JSON.stringify(data));

function measure(pid) {
  const rss = execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' });
  const summary = execFileSync('vmmap', ['-summary', String(pid)], { encoding: 'utf8' });
  const match = /^Physical footprint:\s+([\d.]+)([KMG])/m.exec(summary);
  assert.ok(match, 'vmmap footprint unavailable');
  return { rssMiB: mib(Number(rss) * 1024), footprintMiB: mib(Number(match[1]) * 1024 ** ('KMG'.indexOf(match[2]) + 1)) };
}

async function idle(directory, provider) {
  const entry = fileURLToPath(new URL('../../bin/fishfm-core.mjs', import.meta.url));
  const child = spawn(process.execPath, [entry, '--db', join(directory, provider + '.sqlite'), '--provider', provider],
    { cwd: directory, stdio: ['pipe', 'pipe', 'ignore'] });
  const done = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  try {
    const [first] = await once(lines, 'line', { signal: AbortSignal.timeout(15000) });
    assert.equal(JSON.parse(first).type, 'ready');
    for (const wait of [5500, 10000, 15000]) {
      await delay(wait);
      const report = JSON.parse(readFileSync(join(directory, 'runtime/core.json'), 'utf8'));
      assert.equal(report.pid, child.pid);
      const sample = report.samples.at(-1);
      log({ idle: provider, seconds: Math.round((sample.at - report.startedAt) / 1000),
        ...measure(child.pid), heapMiB: mib(sample.heapUsed) });
    }
  } finally {
    child.stdin.end();
    const guard = setTimeout(() => child.kill('SIGKILL'), 5000);
    try { assert.equal((await done)[0], 0); } finally { clearTimeout(guard); lines.close(); }
  }
}

async function audio(directory) {
  const backend = macBackend({ volume: 0 });
  ensureMacHelper(); // Exclude first-time compilation from both runs.
  const supervisor = new PlaybackSupervisor({ backend });
  const service = new PlaybackService({ supervisor });
  const resource = { handle: join(directory, 'silence.wav') };
  writeTone({ path: resource.handle, amplitude: 0, seconds: 30 });
  try {
    const start = performance.now();
    await service.load({ resource, playInstanceId: 'test', version: 1, muted: true, volume: 0, autoplay: true });
    const loadMs = Math.round(performance.now() - start);
    await delay(1500);
    assert.ok((await service.hostSnapshot()).positionMs > 0);
    const native = supervisor.pid, child = supervisor.child.pid;
    const direct = child === native;
    const snapshot = phase => log({ direct, phase, loadMs, native: measure(native), ...(direct ? {} : { launcher: measure(child) }) });
    snapshot('playing');
    await service.pause({ version: 2 });
    await delay(1500);
    assert.equal((await service.hostSnapshot()).status, 'paused');
    snapshot('paused');
  } finally { await service.close(); }
}

// Compare the same compiled helper with two supervisors. Alternate the
// process order and report both the load reply and confirmed clock advance.
async function latency(directory, baseline) {
  assert.ok(baseline, 'Pass a trusted baseline checkout after --latency');
  const previous = name => import(pathToFileURL(resolve(baseline, 'src/playback', name)));
  const oldSupervisor = (await previous('supervisor.mjs')).PlaybackSupervisor;
  const oldService = (await previous('service.mjs')).PlaybackService;
  const handle = join(directory, 'silent.wav');
  writeTone({ path: handle, amplitude: 0, seconds: 5 });
  ensureMacHelper();
  for (const [index, key] of [...('BA' + 'BAAB'.repeat(4))].entries()) {
    const before = key === 'B';
    const supervisor = before ? new oldSupervisor() : new PlaybackSupervisor();
    const service = before ? new oldService({ supervisor }) : new PlaybackService({ supervisor });
    try {
      let started;
      service.onEvent(event => { if (event.type === 'started') started = performance.now(); });
      const begin = performance.now();
      await service.load({ resource: { handle }, playInstanceId: 'test', version: 1, muted: true, volume: 0, autoplay: true });
      const loadMs = Math.round(performance.now() - begin);
      while (!started && performance.now() - begin < 4000) await delay(10);
      assert.ok(started);
      assert.equal(supervisor.child.pid === supervisor.pid, !before);
      log({ warmup: index < 2, before, loadMs, startedMs: Math.round(started - begin) });
    } finally { await service.close(); }
  }
}

async function sdk() {
  const require = createRequire(import.meta.url);
  const { createNetEaseProvider } = await import('../../src/providers/netease.mjs');
  global.gc();
  const before = process.memoryUsage().heapUsed;
  const files = Object.keys(require.cache).length;
  const snapshot = phase => {
    global.gc();
    log({ sdk: phase, addedHeapMiB: mib(process.memoryUsage().heapUsed - before),
      addedCjsFiles: Object.keys(require.cache).length - files });
  };
  const provider = createNetEaseProvider({ transport: {} });
  assert.ok(provider.getCapabilities());
  snapshot('registered');
  // Reach the actual request path but stop at Axios, before any network I/O.
  const sdkRequire = createRequire(require.resolve('@neteasecloudmusicapienhanced/api'));
  const axios = sdkRequire('axios').default;
  let calls = 0;
  axios.defaults.adapter = async () => { calls++; throw new Error('offline probe'); };
  await assert.rejects(provider.lyrics({ provider: 'netease', providerTrackId: '1' }));
  assert.equal(calls, 1);
  snapshot('first-use');
}

// Both ends share this process. The server reuses one block, never a full body.
async function downloads() {
  const block = Buffer.alloc(65536);
  const server = createServer(async (_request, response) => {
    response.writeHead(200, { 'Content-Length': 160 * block.length });
    for (let i = 0; i < 160 && !response.destroyed; i++) {
      response.write(block);
      await delay(10);
    }
    response.end();
  });
  const staging = new MediaDownloads();
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening');
    for (let i = 1; i <= 4; i++) {
      const start = process.memoryUsage();
      let peakBuffers = start.arrayBuffers, peakHeap = start.heapUsed;
      const timer = setInterval(() => {
        const current = process.memoryUsage();
        peakBuffers = Math.max(peakBuffers, current.arrayBuffers);
        peakHeap = Math.max(peakHeap, current.heapUsed);
      }, 10);
      try {
        const file = await staging.stage('http://127.0.0.1:' + server.address().port + '/zeros');
        await file.release();
      } finally { clearInterval(timer); }
      log({ download: i, startBuffersMiB: mib(start.arrayBuffers), peakBuffersMiB: mib(peakBuffers),
        endBuffersMiB: mib(process.memoryUsage().arrayBuffers), peakHeapMiB: mib(peakHeap) });
    }
  } finally { server.close(); await staging.close(); }
}

const directory = mkdtempSync(join(tmpdir(), 'fishfm-memory-'));
try {
  process.env.DSH_HOME = directory;
  process.env.TMPDIR = directory;
  if (process.argv[2] === '--latency') {
    await latency(directory, process.argv[3]);
  } else if (process.argv[2] === '--audio') {
    await audio(directory);
  } else if (process.argv[2] === '--sdk') {
    await sdk();
  } else if (process.argv[2] === '--downloads') {
    await downloads();
  } else {
    log({ node: process.versions.node, arch: process.arch });
    const p0 = process.argv.includes('--p0');
    execFileSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), '--sdk'],
      { cwd: directory, stdio: 'inherit' });
    if (!p0) await idle(directory, 'fake');
    await idle(directory, 'real');
    await audio(directory);
    if (!p0) execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--downloads'], { cwd: directory, stdio: 'inherit' });
  }
} finally { rmSync(directory, { recursive: true, force: true }); }
