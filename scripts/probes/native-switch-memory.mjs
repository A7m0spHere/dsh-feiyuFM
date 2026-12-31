// Attribute process footprint changes to live allocations vs allocator slack.
// Inspect only Swift processes launched here. No paths or raw heap reports saved.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, copyFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { PlaybackService } from '../../src/playback/service.mjs';
import { PlaybackSupervisor } from '../../src/playback/supervisor.mjs';
import { ensureMacHelper } from '../../src/runtime/macos-helper.mjs';
import { writeTone } from '../make-tone.mjs';

assert.equal(process.platform, 'darwin');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'fishfm-switch-')));
process.env.DSH_HOME = root;
process.env.FISHFM_PLAYBACK_VOLUME = '0';
const a = join(root, 'first.wav'), b = join(root, 'second.wav');
const options = { muted: true, volume: 0, autoplay: true };
const mib = text => {
  const [, value, unit] = text.match(/^([\d.]+)([KMG]?)$/);
  return +(Number(value) * 1024 ** (['', 'K', 'M', 'G'].indexOf(unit) - 2)).toFixed(3);
};
function inspect(pid, objects) {
  const run = (tool, ...args) => execFileSync(tool, [...args, String(pid)], {
    encoding: 'utf8', maxBuffer: 8388608, stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000,
  });
  const map = run('vmmap', '-summary');
  const totals = map.split('\n').findLast(line => line.startsWith('TOTAL ')).trim().split(/\s+/);
  assert.match(map, /MALLOC ZONE/);
  const result = { footprint: mib(map.match(/^Physical footprint:\s*(\S+)/m)[1]),
    mallocMiB: mib(totals[6]), fragmentationMiB: mib(totals[7]) };
  if (objects) {
    const heap = run('heap');
    for (const type of ['AVPlayer', 'AVPlayerItem', 'AVURLAsset']) {
      const row = heap.split('\n').find(line => line.trim().split(/\s+/)[3] === type);
      result[type] = row ? Number(row.trim().split(/\s+/)[0]) : 0;
    }
    result.audioFiles = run('lsof', '-n', '-Fn', '-p').split('\n').filter(s => s === 'n' + a || s === 'n' + b).length;
  }
  return result;
}

async function run(mode, round) {
  const supervisor = new PlaybackSupervisor(), playback = new PlaybackService({ supervisor });
  const swap = mode === 'swap';
  try {
    await playback.load({ ...options, resource: { handle: a }, version: 1, playInstanceId: 'a' });
    const pid = supervisor.pid;
    const sample = (phase, start, objects = false) => {
      const ms = Math.round(performance.now() - start);
      console.log(JSON.stringify({ mode, round, phase, ms, ...inspect(pid, objects) }));
    };
    const start = performance.now();
    await wait(600);
    assert.ok((await playback.hostSnapshot()).positionMs > 0);
    sample('playing', start);
    const resource = { handle: b };
    if (swap) await playback.preload({ resource, version: 1 });
    await wait(500);
    sample('before', start, true);
    const result = await playback.load({ ...options, resource, version: 2, playInstanceId: 'b', usePreload: swap });
    assert.equal(result.preloaded, swap);
    const switched = performance.now();
    for (const delta of [600, 5000, 15000]) {
      await wait(Math.max(0, switched + delta - performance.now()));
      assert.ok((await playback.hostSnapshot()).positionMs > 0);
      sample('after' + delta, switched, delta !== 5000);
    }
    await playback.stop({ version: 3 });
    const stopped = performance.now();
    await wait(1000);
    sample('stop', stopped, true);
    const check = spawnSync('leaks', [String(pid)], { encoding: 'utf8', timeout: 20000, maxBuffer: 8388608 });
    const match = check.stdout?.match(/: (\d+) leaks? for (\d+) total leaked bytes/);
    console.log(JSON.stringify({ mode, round, leaks: match ? Number(match[1]) : null, bytes: match ? Number(match[2]) : null }));
  } finally { await playback.close(); }
}

try {
  ensureMacHelper();
  writeTone({ path: a, seconds: 120, amplitude: 0 });
  copyFileSync(a, b);
  for (const [i, mode] of ['direct', 'swap', 'swap', 'direct', 'direct', 'swap'].entries()) await run(mode, i + 1);
} finally { rmSync(root, { recursive: true, force: true }); }
