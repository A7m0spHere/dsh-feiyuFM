// Local, silent WPF measurements. No platform account, downloads or DSH profile.
import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { powerShellCandidates, wpfBackend, WPF_HOST_SCRIPT } from '../../src/playback/backends.mjs';
import { PlaybackService } from '../../src/playback/service.mjs';
import { PlaybackSupervisor } from '../../src/playback/supervisor.mjs';
import { writeTone } from '../make-tone.mjs';

if (process.platform !== 'win32') throw new Error('This probe needs Windows and a working audio device');
const baseline = process.argv[2];
const samples = 20;

function summarize(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const percentile = p => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(1);
  return { p50: percentile(0.5), p95: percentile(0.95) };
}

async function measure(candidate, script, resource) {
  const backend = wpfBackend({ candidates: [candidate], volume: 0, warmHolders: 0 });
  const supervisor = new PlaybackSupervisor({ backend: { ...backend, script } });
  const service = new PlaybackService({ supervisor });
  const starts = new Map();
  service.onEvent(event => {
    if (event.type === 'started') starts.set(event.playInstanceId, performance.now());
  });
  const load = [], started = [], pause = [];
  const options = { resource, muted: true, volume: 0, autoplay: true };
  let version = 1;
  try {
    await service.load({ ...options, playInstanceId: 'initial', version });
    // Discard the first swap. Vary command timing across the old 200 ms tick.
    for (let i = 0; i <= samples; i++) {
      await service.preload({ resource, version });
      await delay((i * 83) % 200);
      const playInstanceId = 'swap-' + i;
      const before = performance.now();
      const result = await service.load({ ...options, playInstanceId, version: ++version, usePreload: true });
      const loadMs = performance.now() - before;
      assert.equal(result.preloaded, true);
      while (!starts.has(playInstanceId) && performance.now() - before < 5000) await delay(5);
      assert.ok(starts.has(playInstanceId), 'missing audio timeline advance for ' + playInstanceId);
      await delay((i * 61) % 200);
      const pauseAt = performance.now();
      await service.pause({ version: ++version });
      const pauseMs = performance.now() - pauseAt;
      assert.equal(supervisor.hostState.status, 'paused');
      assert.equal(supervisor.hostState.playInstanceId, playInstanceId);
      if (i === 0) continue;
      load.push(loadMs);
      started.push(starts.get(playInstanceId) - before);
      pause.push(pauseMs);
    }
    return { samples, loadMs: summarize(load), startedMs: summarize(started), pauseMs: summarize(pause) };
  } finally {
    await service.close();
  }
}

const directory = mkdtempSync(join(tmpdir(), 'fishfm-wpf-latency-'));
const handle = join(directory, 'silent.wav');
try {
  writeTone({ path: handle, seconds: 15, amplitude: 0 });
  for (const candidate of powerShellCandidates().filter(c => c.source !== 'override')) {
    const run = async (variant, script) => {
      const result = await measure(candidate, script, { handle });
      console.log(JSON.stringify({ shell: candidate.label, variant, ...result }));
    };
    if (baseline) await run('baseline', resolve(baseline));
    await run('current', WPF_HOST_SCRIPT);
  }
} finally {
  try { unlinkSync(handle); } finally { rmdirSync(directory); }
}
