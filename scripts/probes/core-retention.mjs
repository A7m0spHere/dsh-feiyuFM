// Stress the production code with synthetic events. No SDK, audio or account.
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setImmediate as turn } from 'node:timers/promises';
import { createCoreHost } from '../../src/core-host.mjs';
import { createLyricsService } from '../../src/lyrics.mjs';
import { createRuntimeEvidence } from '../../src/runtime/evidence.mjs';
import { PlaybackSupervisor } from '../../src/playback/supervisor.mjs';

assert.ok(global.gc, 'Run with --expose-gc');
const mib = bytes => +(bytes / 1048576).toFixed(3);
async function sample(phase, count, details = {}) {
  await turn();
  global.gc(); global.gc();
  const usage = process.memoryUsage();
  console.log(JSON.stringify({ phase, count, heap: mib(usage.heapUsed), buffers: mib(usage.arrayBuffers),
    rss: mib(usage.rss), ...details }));
}
const track = n => ({ provider: 'netease', providerTrackId: String(n), title: 'Test ' + n, durationMs: 180000 });

async function markers() {
  const stdout = new PassThrough();
  let logged = 0;
  const supervisor = new PlaybackSupervisor({ onLog() { logged++; } });
  supervisor._attachOutput({ stdout });
  for (let i = 0; i <= 100000; i++) {
    if (i) stdout.write('FISHFM_PLAYBACK_' + ['MEDIA_ENDED', 'PRELOAD_READY', 'PRELOAD_SWAP'][i % 3] + '\n');
    if ([0, 1000, 10000, 50000, 100000].includes(i)) {
      assert.equal(logged, i);
      await sample('markers', i, { kept: supervisor.markers.length, diagnostics: supervisor.diagnostics.length });
    }
  }
  stdout.end();
  await supervisor.dispose();
}

async function lyrics() {
  const rows = +(process.argv[3] ?? 100);
  let requests = 0, context = 0, time = 0;
  const adapter = { lyricsContext: () => context, async lyrics(t) {
    requests++;
    const lines = Array.from({ length: rows }, (_, n) => ({ id: n * 180 + ':' + n, startMs: n * 180, endMs: (n + 1) * 180,
      text: '示例行 ' + t.providerTrackId + '-' + n, translation: 'Test ' + n, romanization: 'sample ' + n }));
    return { track: t, status: 'synced', source: 'netease', format: 'lrc', lines, text: '' };
  } };
  const service = createLyricsService({ providerFor: () => adapter, now: () => time });
  const get = async n => {
    const value = await service.get(track(n));
    assert.equal(value.lines.length, rows);
    assert.equal(value.lines.at(-1).text, '示例行 ' + n + '-' + (rows - 1));
  };
  for (let i = 0; i <= 300; i++) {
    if (i) await get(i);
    if ([0, 50, 100, 200, 300].includes(i)) await sample('lyrics', i, { rows, requests });
  }
  const start = performance.now();
  for (let i = 201; i <= 300; i++) await get(i);
  assert.equal(requests, 300);
  await sample('hits', 100, { rows, requests, totalMs: Math.round(performance.now() - start) });
  context++;
  await get(300);
  assert.equal(requests, 301);
  await sample('account-change', 1, { rows });
  time += 86400001;
  await get(300);
  assert.equal(requests, 302);
  await sample('expired', 1, { rows });
  service.close();
  await sample('closed', 0, { rows });
}

async function switches() {
  const count = Number(process.argv[3] ?? 3000);
  assert.ok(Number.isSafeInteger(count) && count > 0);
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-core-soak-'));
  let now = Date.now();
  const evidence = createRuntimeEvidence({ now: () => now, mode: 'synthetic' });
  const host = createCoreHost({ dbPath: join(directory, 'synthetic.sqlite'), selectionMode: 'queue', playbackMode: 'fake',
    clock: { now: () => now }, now: () => now, output: { write() {} }, onLog: evidence.event,
    provider: { async resolve(t) { return { handle: 'fake:' + t.providerTrackId }; } } });
  try {
    await host.start();
    const { core, playback } = host;
    for (let i = 1; i <= count; i++) {
      core.dispatch({ type: 'requestTrack', track: track(i % 128), commandId: 'turn-' + i });
      await core.waitForIdle();
      assert.equal(core.state.status, 'playing');
      const { playInstanceId } = core.state.current;
      for (let step = 1; step <= 4; step++) {
        now += 1000;
        playback.emit({ type: 'progress', playInstanceId, positionMs: step * 1000, effectiveDeltaMs: 1000 });
      }
      playback.calls.length = 0; // Don't count the test double's spy array.
      if (i % 500 === 0 || i === count) {
        assert.equal(core.tasks.size + core.resolveInflight.size, 0);
        assert.ok(core.resourceExpiries.size <= 32 && core.resourceCache.size <= 8);
        await sample('switches', i, { timers: process.getActiveResourcesInfo().filter(t => t === 'Timeout').length, history: host.store.db.prepare('SELECT count(*) AS n FROM listen_history').get().n,
          cache: core.resourceCache.size, expiry: core.resourceExpiries.size, evidence: evidence.report().events.length });
      }
    }
  } finally { await host.close(); evidence.close(); rmSync(directory, { recursive: true, force: true }); }
}

const run = { markers, lyrics, switches }[process.argv[2]];
assert.ok(run, 'Select markers, lyrics [rows] or switches');
await run();
