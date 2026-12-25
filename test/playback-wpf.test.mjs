// Real WPF regression: no play command is sent, so this test cannot emit sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PlaybackSupervisor } from '../src/playback/supervisor.mjs';
import { PlaybackService } from '../src/playback/service.mjs';
import { wpfBackend, powerShellCandidates, WPF_HOST_SCRIPT } from '../src/playback/backends.mjs';

// Real WPF media decoding needs a usable Windows audio environment. Hosted CI
// runs the pipe/fake-backend checks; real media regressions remain enabled locally.
const skipRealAudio = process.platform !== 'win32' || process.env.FISHFM_TEST_REAL_AUDIO === '0';

test('real WPF volume survives preload swaps and changing it preserves pause in both shells', { skip: skipRealAudio, timeout: 60000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-volume-'));
  const media = join(directory, 'silent.wav');
  writeFileSync(media, silentWav(15));
  try {
    for (const candidate of powerShellCandidates().filter(candidate => candidate.source !== 'override')) {
      const supervisor = new PlaybackSupervisor({ backend: wpfBackend({ candidates: [candidate], warmHolders: 0, adaptiveWarm: false }) });
      const service = new PlaybackService({ supervisor, progressIntervalMs: 0 });
      try {
        await service.load({ resource: { handle: media }, playInstanceId: 'volume-a', version: 1, volume: 0.23, muted: true, autoplay: true });
        assert.equal((await service.hostSnapshot()).volume, 0.23);
        await service.setVolume({ volume: 0.67, muted: true });
        assert.equal((await service.hostSnapshot()).volume, 0.67);
        await service.preload({ resource: { handle: media }, version: 1 });
        const swapped = await service.load({ resource: { handle: media }, playInstanceId: 'volume-b', version: 2, volume: 0.67, muted: true, autoplay: true, usePreload: true });
        assert.equal(swapped.preloaded, true);
        assert.equal((await service.hostSnapshot()).volume, 0.67);
        await service.pause({ version: 3 });
        const before = await service.hostSnapshot();
        await service.setVolume({ volume: 0.81, muted: false });
        const after = await service.hostSnapshot();
        assert.equal(after.volume, 0.81);
        assert.equal(after.muted, false);
        assert.equal(after.status, 'paused');
        assert.equal(after.version, before.version);
        assert.equal(after.positionMs, before.positionMs);
      } finally { await service.close(); }
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('real WPF local staging preserves pause, resume, preload swaps and file cleanup in both shells', { skip: skipRealAudio, timeout: 60000 }, async () => {
  const wav = silentWav(15);
  const server = createServer((_request, response) => { response.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length }); response.end(wav); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const candidate of powerShellCandidates().filter(c => c.source !== 'override')) {
      const supervisor = new PlaybackSupervisor({ backend: wpfBackend({ candidates: [candidate], volume: 0, warmHolders: 0, adaptiveWarm: false }) });
      const service = new PlaybackService({ supervisor, progressIntervalMs: 0 }), events = [];
      service.onEvent(e => events.push(e)); let directory;
      try {
        const a = { handle: `${origin}/a.wav` }, b = { handle: `${origin}/b.wav` };
        await service.load({ resource: a, playInstanceId: 'stage-a', version: 1, muted: true, autoplay: true });
        await waitFor(() => events.some(e => e.type === 'progress' && e.positionMs > 100), 5000, 'real staged progress');
        const activeFile = service._mediaActive.handle;
        await service.preload({ resource: b, version: 1 });
        const cancelledFile = service._preload.media.handle;
        await service.pause({ version: 2 });
        const paused = await service.hostSnapshot(); await new Promise(resolve => setTimeout(resolve, 350));
        assert.equal((await service.hostSnapshot()).positionMs, paused.positionMs);
        assert.equal(service.state().preloadStatus, 'idle');
        assert.equal(existsSync(cancelledFile), false);
        await service.play({ playInstanceId: 'stage-a', version: 3 });
        await service.preload({ resource: b, version: 3 });
        const nextFile = service._preload.media.handle;
        const loaded = await service.load({ resource: b, playInstanceId: 'stage-b', version: 4, muted: true, autoplay: true, usePreload: true });
        assert.equal(loaded.preloaded, true);
        assert.equal(existsSync(activeFile), false, 'swapped-out player must release its previous local source');
        assert.equal(existsSync(nextFile), true);
        await service.stop({ version: 5 }); assert.equal(existsSync(nextFile), false);
        directory = await service.mediaDownloads.directory;
      } finally { await service.close(); }
      assert.equal(existsSync(directory), false);
    }
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

function silentWav(seconds = 2, sampleRate = 8000) {
  const frames = Math.max(1, Math.round(seconds * sampleRate));
  const dataBytes = frames * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}

async function waitFor(predicate, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('timed out waiting for ' + what);
}

test('WPF playback pump reports runtime failures and sustained stalls once, preserving pause and real progress',
  { skip: process.platform !== 'win32' }, async () => {
    const directory = mkdtempSync(join(tmpdir(), 'fishfm-pump-'));
    const script = join(directory, 'pump.ps1');
    // Execute the actual host functions with a controlled timeline, rather than
    // depending on a codec/network failure to happen at a particular instant.
    writeFileSync(script, `param([string]$HostScript)
$ErrorActionPreference = 'Stop'
$tokens = $null; $parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($HostScript, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -gt 0) { throw ($parseErrors | Out-String) }
$names = @('Get-State', 'Get-Position', 'Step-Playback', 'Fail-Playback')
foreach ($function in $ast.FindAll({ param($node)
  $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -in $names
}, $true)) { Invoke-Expression $function.Extent.Text }
$script:events = @()
function Send-Event($name, $extra) { $script:events += @{ event = $name; instance = $script:instance; version = $script:version; extra = $extra } }
function Write-Marker($text) { }
$script:player = [pscustomobject]@{ Position = [TimeSpan]::Zero }
$script:player | Add-Member ScriptMethod Stop { }
$script:player | Add-Member ScriptMethod Close { }
$script:instance = 'pump'; $script:version = 7
$script:durationMs = 10000; $script:muted = $true; $script:seekSupported = $true; $script:resource = 'fake:pump'
$script:progressWatch = [System.Diagnostics.Stopwatch]::new()
$script:stallTimeoutMs = 15000
$script:status = 'playing'; $script:failed = 'media_failed'; $script:failedMessage = 'stream failed'
$script:positionAtPlay = 0; $script:lastProgress = -1; $script:startedSent = $false
Step-Playback; Step-Playback
$failedState = Get-State
$failureEvents = @($script:events)
$script:events = @(); $script:failed = $null; $script:failedMessage = $null; $script:status = 'playing'
$script:progressWatch.Restart()
Step-Playback
$briefEvents = $script:events.Count
# Paused timelines never raise a stall, even with a stopped/expired clock.
$script:status = 'paused'; $script:stallTimeoutMs = 0
Step-Playback
$pausedEvents = $script:events.Count
# Real progress wins over an expired deadline.
$script:status = 'playing'; $script:player.Position = [TimeSpan]::FromMilliseconds(1000)
Step-Playback
$advancedStatus = $script:status
$advancedEvent = $script:events[-1].event
# The same frozen timeline must now fail once and remain discoverable in state.
$script:events = @()
Step-Playback; Step-Playback
$stalledState = Get-State
@{ failure = $failedState; failureEvents = $failureEvents; briefEvents = $briefEvents; pausedEvents = $pausedEvents;
 advancedStatus = $advancedStatus; advancedEvent = $advancedEvent; stall = $stalledState; stallEvents = @($script:events) } | ConvertTo-Json -Depth 8 -Compress
`, 'utf8');
    try {
      // Verify syntax and behavior in every installed product shell.
      let checked = 0;
      for (const candidate of powerShellCandidates().filter(item => item.source !== 'override')) {
        let output;
        try { output = await promisify(execFile)(candidate.command,
          [...candidate.args, script, '-HostScript', WPF_HOST_SCRIPT], { windowsHide: true, timeout: 15000 }); }
        catch (error) { if (error.code === 'ENOENT') continue; throw error; }
        const result = JSON.parse(output.stdout.trim());
        checked++;
        assert.equal(result.failure.status, 'error', candidate.label);
        assert.equal(result.failure.errorCode, 'media_failed');
        assert.equal(result.failure.playInstanceId, 'pump');
        assert.equal(result.failureEvents.length, 1);
        assert.equal(result.failureEvents[0].extra.retryable, true);
        assert.equal(result.briefEvents, 0);
        assert.equal(result.pausedEvents, 0);
        assert.equal(result.advancedStatus, 'playing');
        assert.equal(result.advancedEvent, 'started');
        assert.equal(result.stall.errorCode, 'media_stalled');
        assert.equal(result.stallEvents.length, 1);
      }
      assert.ok(checked > 0, 'at least one PowerShell must execute the host functions');
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });

test('WPF accepts stop while a remote media open is stalled', { skip: process.platform !== 'win32' }, async () => {
  let requested;
  const received = new Promise(resolve => { requested = resolve; });
  const server = createServer(() => requested()); // Deliberately withhold HTTP headers.
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const supervisor = new PlaybackSupervisor({ backend: wpfBackend() });
  const service = new PlaybackService({ supervisor, openTimeoutMs: 8000, commandTimeoutMs: 1500 });
  const controller = new AbortController();
  let loading;
  let cancelled;
  let guard;
  try {
    await supervisor.ensureHost();
    await service.setMuted({ muted: true, version: 1 });
    loading = service.load({ resource: { handle: `http://127.0.0.1:${server.address().port}/stalled.wav` }, playInstanceId: 'stalled-open', version: 1, signal: controller.signal });
    cancelled = assert.rejects(loading, error => error.code === 'cancelled');
    cancelled.catch(() => {});
    await Promise.race([received, new Promise((_, reject) => { guard = setTimeout(() => reject(new Error('WPF did not request the test media')), 5000); })]);
    clearTimeout(guard);
    controller.abort();
    await cancelled;
    const started = performance.now();
    await service.stop({ version: 2 });
    assert.ok(performance.now() - started < 1500, 'stop must not wait for the old media-open deadline');
    assert.equal(supervisor.connected, true);
    assert.equal((await service.hostSnapshot()).status, 'idle');
    assert.equal(supervisor.transport.pending.size, 0, 'superseded load must also receive an acknowledgement');
  } finally {
    clearTimeout(guard); controller.abort();
    await loading?.catch(() => {});
    await cancelled?.catch(() => {});
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await service.close({ gracefulTimeoutMs: 1500 });
    await closed;
  }
});

for (const control of ['cancelPreload', 'pause']) {
  test(`WPF ${control} acknowledges a stalled standby open without dropping the active pipe`,
    { skip: process.platform !== 'win32' }, async () => {
      let requested;
      const received = new Promise(resolve => { requested = resolve; });
      const server = createServer(() => requested()); // Hold the standby HTTP open.
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      const supervisor = new PlaybackSupervisor({ backend: wpfBackend({ warmHolders: 0 }) });
      const service = new PlaybackService({ supervisor, openTimeoutMs: 8000, commandTimeoutMs: 1500 });
      let opening, rejected, guard;
      try {
        await supervisor.ensureHost();
        opening = service.preload({ resource: { handle: `http://127.0.0.1:${server.address().port}/standby.wav` }, version: 1 });
        rejected = assert.rejects(opening, error => error.code === 'cancelled');
        rejected.catch(() => {});
        await Promise.race([received, new Promise((_, reject) => {
          guard = setTimeout(() => reject(new Error('WPF did not request standby media')), 5000);
        })]);
        clearTimeout(guard);
        await service[control]({ version: 2 });
        await rejected;
        assert.equal(supervisor.connected, true);
        assert.equal(supervisor.transport.pending.size, 0, 'cancelled standby must also settle its original IPC request');
        assert.equal(service.state().preloadStatus, 'idle');
        assert.equal((await service.hostSnapshot()).status, 'idle');
      } finally {
        clearTimeout(guard);
        const closed = new Promise(resolve => server.close(resolve));
        server.closeAllConnections();
        await service.close({ gracefulTimeoutMs: 1500 });
        await opening?.catch(() => {});
        await rejected?.catch(() => {});
        await closed;
      }
    });
}

test('WPF re-opens the same source after a resume-style reload', { skip: skipRealAudio }, async () => {
  // The reuse-player path must not assume Open() on the same source fires
  // MediaOpened again: a resume/recovery reload has to tear the old media down.
  // Opening a valid WAV needs a real audio device; hosted CI skips this test.
  const wav = silentWav(2);
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length });
    response.end(wav);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/same.wav';
  const supervisor = new PlaybackSupervisor({ backend: wpfBackend({ warmHolders: 0 }) });
  const logs = [];
  const service = new PlaybackService({ supervisor, openTimeoutMs: 8000, commandTimeoutMs: 3000, onLog: entry => logs.push(entry) });
  const events = [];
  service.onEvent((event) => events.push(event));
  try {
    await supervisor.ensureHost();
    await service.setMuted({ muted: true, version: 1 });
    await service.load({ resource: { handle: url }, playInstanceId: 'same-1', version: 2 });
    await service.play({ playInstanceId: 'same-1', version: 2 });
    await waitFor(() => events.some((event) => event.type === 'started' && event.playInstanceId === 'same-1'), 8000, 'first start');
    const switched = logs.find(entry => entry.type === 'host-command' && entry.name === 'load');
    const hostStarted = logs.find(entry => entry.type === 'host-event' && entry.event === 'started');
    assert.ok(Number.isSafeInteger(switched.hostStartedAt));
    assert.ok(hostStarted.hostEventAt >= switched.hostStartedAt, 'WPF supplies its actual switch and start timestamps');

    // A pause result must refresh the cached host state, or a resume can never
    // be recognised as directly resumable.
    await service.pause({ version: 2 });
    assert.equal(service.canResume({ playInstanceId: 'same-1' }), true, 'a paused host must be directly resumable');
    await service.play({ playInstanceId: 'same-1', version: 2 });

    const started = performance.now();
    await service.load({ resource: { handle: url }, playInstanceId: 'same-2', version: 3 });
    await service.play({ playInstanceId: 'same-2', version: 3 });
    await waitFor(() => events.some((event) => event.type === 'started' && event.playInstanceId === 'same-2'), 8000, 'second start');
    assert.ok(performance.now() - started < 6000, 're-opening the same handle must not wait out the open timeout');
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await service.close({ gracefulTimeoutMs: 3000 });
    await closed;
  }
});

test('WPF exits immediately on client disconnect when owner process is gone', { skip: process.platform !== 'win32', timeout: 30000 }, async () => {
  const { spawn } = await import('node:child_process');
  const owner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  const supervisor = new PlaybackSupervisor({
    backend: wpfBackend({ warmHolders: 0, adaptiveWarm: false }),
    ownerPid: owner.pid,
  });
  try {
    const hello = await supervisor.ensureHost();
    const hostPid = hello.pid;
    assert.ok(hostPid > 0);
    const hostChild = supervisor.child;
    const hostExited = new Promise((resolve) => hostChild.once('exit', () => resolve(true)));
    owner.kill();
    await new Promise((resolve) => owner.once('exit', resolve));
    const disconnectedAt = performance.now();
    // Simulate core crashing/disappearing right after owner exits.
    supervisor.transport.close({ reason: new Error('owner crashed') });
    await Promise.race([
      hostExited,
      new Promise((_, reject) => setTimeout(() => reject(new Error('WPF host did not exit promptly after owner vanished')), 4000)),
    ]);
    const elapsed = performance.now() - disconnectedAt;
    assert.ok(elapsed < 1500, `WPF host should exit quickly once owner is gone and pipe drops, took ${Math.round(elapsed)}ms`);
    assert.ok(supervisor.markers.some((marker) => marker.includes('OWNER_GONE')), 'expected OWNER_GONE marker');
    let alive = true;
    try { process.kill(hostPid, 0); } catch { alive = false; }
    assert.equal(alive, false);
  } finally {
    try { owner.kill(); } catch { /* already gone */ }
    await supervisor.dispose();
  }
});
