// Offline component measurements. The SDK subset and direct spawn are experiments,
// not production paths. Never read a Desktop profile or request platform media.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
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

async function audio(directory, direct) {
  const backend = macBackend({ volume: 0 });
  const helper = ensureMacHelper(); // Exclude first-time compilation from both runs.
  if (direct) {
    backend.candidates = [{ command: helper, args: [], label: 'direct' }];
    backend.script = 'playback';
  }
  const supervisor = new PlaybackSupervisor({ backend });
  const service = new PlaybackService({ supervisor });
  const resource = { handle: join(directory, 'silence.wav') };
  writeTone({ path: resource.handle, amplitude: 0, seconds: 30 });
  try {
    await service.load({ resource, playInstanceId: 'test', version: 1, muted: true, volume: 0, autoplay: true });
    await delay(1500);
    assert.ok((await service.hostSnapshot()).positionMs > 0);
    const native = supervisor.pid, child = supervisor.child.pid;
    assert.equal(child === native, direct);
    const snapshot = phase => log({ direct, phase, native: measure(native), ...(direct ? {} : { launcher: measure(child) }) });
    snapshot('playing');
    await service.pause({ version: 2 });
    await delay(1500);
    assert.equal((await service.hostSnapshot()).status, 'paused');
    snapshot('paused');
  } finally { await service.close(); }
}

async function sdk(mode) {
  const require = createRequire(import.meta.url);
  const { createNetEaseProvider } = await import('../../src/providers/netease.mjs');
  global.gc();
  const before = process.memoryUsage().heapUsed;
  const files = Object.keys(require.cache).length;
  const options = { transport: {} };
  if (mode === 'subset') {
    const pkg = '@neteasecloudmusicapienhanced/api';
    const names = ['lyric', 'login_qr_key', 'login_qr_check', 'login_status', 'user_record', 'likelist',
      'user_playlist', 'playlist_detail', 'song_detail', 'recommend_songs', 'personal_fm', 'simi_song'];
    // util/request reads this file at import. main.js normally creates it.
    writeFileSync(join(tmpdir(), 'anonymous_token'), '', { flag: 'wx' });
    require(pkg + '/util/request.js');
    options.communityApi = Object.fromEntries(names.map(name => [name, require(pkg + '/module/' + name + '.js')]));
  }
  const provider = createNetEaseProvider(options);
  global.gc();
  log({ sdk: mode, addedHeapMiB: mib(process.memoryUsage().heapUsed - before),
    addedCjsFiles: Object.keys(require.cache).length - files });
  assert.ok(provider.getCapabilities());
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
  if (process.argv[2] === '--sdk') {
    await sdk(process.argv[3]);
  } else if (process.argv[2] === '--downloads') {
    await downloads();
  } else {
    log({ node: process.versions.node, arch: process.arch });
    for (const mode of ['subset', 'full']) {
      execFileSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), '--sdk', mode],
        { cwd: directory, stdio: 'inherit' });
    }
    for (const provider of ['fake', 'real']) await idle(directory, provider);
    for (const direct of [false, true]) await audio(directory, direct);
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--downloads'], { cwd: directory, stdio: 'inherit' });
  }
} finally { rmSync(directory, { recursive: true, force: true }); }
