// Default: separate synthetic sender, no device. --native compares the Swift
// processes with silent local WAV data. No music, account or Desktop profile.
import assert from 'node:assert/strict';
import { fork, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { MediaDownloads } from '../../src/playback/media-download.mjs';
import { PlaybackService } from '../../src/playback/service.mjs';

const MiB = 1024 * 1024;
const mib = bytes => +(bytes / MiB).toFixed(2);

async function receive({ mode, size, pace, port }) {
  const media = new MediaDownloads();
  const files = [];
  const supervisor = {
    connected: true, generation: 1,
    async request(command) {
      if (command.resource && command.resource !== 'local') files.push(command.resource);
      return { positionMs: 0, preloaded: command.type === 'preload' || command.usePreload === true };
    },
    async dispose() {},
  };
  const service = new PlaybackService({ supervisor, mediaDownloads: media });
  const resource = { handle: 'http://127.0.0.1:' + port + '/synthetic' };
  try {
    if (mode === 'preload') await service.load({ resource: { handle: 'local' }, playInstanceId: 'A', version: 1 });
    global.gc();
    const base = process.memoryUsage();
    let buffers = base.arrayBuffers, rss = base.rss;
    const sample = () => {
      const m = process.memoryUsage();
      buffers = Math.max(buffers, m.arrayBuffers);
      rss = Math.max(rss, m.rss);
    };
    const timer = setInterval(sample, 1);
    const start = performance.now();
    try {
      if (mode === 'preload') {
        await service.preload({ resource, version: 1 });
        assert.ok(service.isPreloaded(resource));
        const result = await service.load({ resource, playInstanceId: 'B', version: 2, usePreload: true });
        assert.ok(result.preloaded);
        assert.equal(files.length, 2);
        assert.equal(files[0], files[1]);
      } else await service.load({ resource, playInstanceId: 'A', version: 1 });
      sample();
    } finally { clearInterval(timer); }
    const elapsedMs = Math.round(performance.now() - start);
    assert.equal(statSync(files[0]).size, size * MiB);
    const footprint = process.platform === 'darwin'
      ? execFileSync('vmmap', ['-summary', String(process.pid)], { encoding: 'utf8' })
        .match(/^Physical footprint \(peak\):\s*([\d.]+)M/m)?.[1] : null;
    await service.stop({ version: 3 });
    assert.equal(media.entries.size, 0);
    console.log(JSON.stringify({ mode, size, pace, elapsedMs, peakBuffersDeltaMiB: mib(buffers - base.arrayBuffers),
      peakRssDeltaMiB: mib(rss - base.rss), peakFootprintMiB: footprint ? Number(footprint) : null }));
  } finally { await service.close(); }
}

async function measure(mode, size, pace) {
  const block = Buffer.alloc(16384, 37);
  let requests = 0;
  const server = createServer(async (_req, res) => {
    requests++;
    res.writeHead(200, { 'content-length': size * MiB });
    for (let i = 0; i < size * 64 && !res.destroyed; i++) {
      if (!res.write(block)) await once(res, 'drain');
      if (pace && i % 4 === 3) await delay(pace);
    }
    res.end();
  });
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const child = fork(import.meta.filename, [], { execArgv: ['--expose-gc'] });
    child.send({ mode, size, pace, port: server.address().port });
    assert.equal((await once(child, 'exit'))[0], 0);
    assert.equal(requests, 1);
  } finally { server.closeAllConnections(); server.close(); }
}

async function nativeStandby(baseline) {
  assert.ok(process.platform === 'darwin' && baseline, 'Pass --native <trusted baseline checkout> on macOS');
  const { writeTone } = await import('../make-tone.mjs');
  const { ensureMacHelper } = await import('../../src/runtime/macos-helper.mjs');
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-standby-'));
  process.env.DSH_HOME = directory;
  process.env.FISHFM_PLAYBACK_VOLUME = '0';
  const path = join(directory, 'silent.wav');
  const footprint = pid => {
    const out = execFileSync('vmmap', ['-summary', String(pid)], { encoding: 'utf8' });
    return Number(out.match(/^Physical footprint:\s*([\d.]+)M/m)[1]);
  };
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.writeHead(200, { 'content-length': statSync(path).size });
    createReadStream(path).pipe(res);
  });
  try {
    writeTone({ path, seconds: 120, amplitude: 0 });
    ensureMacHelper();
    await once(server.listen(0, '127.0.0.1'), 'listening');
    for (const name of ['old', 'new', 'new', 'old', 'old', 'new']) {
      const root = name === 'old' ? baseline : resolve(import.meta.dirname, '../..');
      const load = file => import(pathToFileURL(resolve(root, 'src/playback', file)));
      const { PlaybackService: Service } = await load('service.mjs');
      const { PlaybackSupervisor } = await load('supervisor.mjs');
      const supervisor = new PlaybackSupervisor();
      const service = new Service({ supervisor });
      const resource = { handle: 'http://127.0.0.1:' + server.address().port + '/silent.wav' };
      const before = requests;
      try {
        const options = { muted: true, volume: 0, autoplay: true };
        await service.load({ ...options, resource: { handle: path }, version: 1, playInstanceId: 'a' });
        await delay(600);
        assert.ok((await service.hostSnapshot()).positionMs > 0);
        const playing = footprint(supervisor.pid);
        await service.preload({ resource, version: 1 });
        await delay(500);
        assert.ok(service.isPreloaded(resource));
        const standby = footprint(supervisor.pid);
        const result = await service.load({ ...options, resource, version: 2, playInstanceId: 'b', usePreload: true });
        assert.equal(result.preloaded, true);
        await delay(600);
        assert.ok((await service.hostSnapshot()).positionMs > 0);
        const switched = footprint(supervisor.pid);
        await service.stop({ version: 3 });
        assert.equal(requests - before, 1);
        assert.equal(service.mediaDownloads.entries.size, 0);
        console.log(JSON.stringify({ name, playing, standby, switched, requests: requests - before }));
      } finally { await service.close(); }
    }
  } finally {
    server.closeAllConnections(); server.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--native') {
  await nativeStandby(process.argv[3]);
} else if (process.send) {
  const [input] = await once(process, 'message');
  process.disconnect();
  await receive(input);
} else {
  for (const mode of ['load', 'preload']) {
    await measure(mode, 10, 4);
    await measure(mode, 40, 0);
  }
}
