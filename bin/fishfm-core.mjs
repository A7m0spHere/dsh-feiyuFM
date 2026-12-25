#!/usr/bin/env node
// Entry point the DSH plugin spawns (and later the desktop UI may attach to).
// Owns the queue, the database and the audio backend; speaks JSON lines on
// stdio. The plugin is responsible for stopping this process on unload.
//
//   node bin/fishfm-core.mjs [--db <path>] [--playback real|fake] [--provider real|fake]
//                             [--selection environment|queue]
//
// `real` is the product path: with no platform adapter installed yet (P2/P4),
// track resolution fails with provider_unavailable rather than inventing a
// playable handle. `fake` exists for tests and offline debugging only.
// `--selection queue` uses the Phase 1 fixed-candidate debug queue instead of
// the user's imported environment.
import { buildProviderRegistry, createProviderFacade, runCoreHost } from '../src/core-host.mjs';
import { FakeProvider } from '../src/fakes.mjs';
import { MusicStore } from '../src/storage.mjs';
import { createPlatformCredentials } from '../src/providers/credentials.mjs';
import { neteaseEndpoints } from '../src/providers/endpoints/netease.mjs';
import { createQQCommunityTransport } from '../src/providers/qq-transport.mjs';
import { networkProxyView } from '../src/network.mjs';
import { dirname, join, resolve } from 'node:path';
import { createRuntimeEvidence } from '../src/runtime/evidence.mjs';

const argValue = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const dbPath = argValue('--db', ':memory:');
const playbackMode = argValue('--playback', 'real');
const providerMode = argValue('--provider', 'real');
const selectionMode = argValue('--selection', 'environment');
const rawOwnerPid = Number(argValue('--owner-pid', '0'));
const ownerPid = Number.isSafeInteger(rawOwnerPid) && rawOwnerPid > 0 ? rawOwnerPid : 0;
if (!['real', 'fake'].includes(playbackMode)) throw new Error('--playback must be real or fake');
if (!['real', 'fake'].includes(providerMode)) throw new Error('--provider must be real or fake');
if (!['environment', 'queue'].includes(selectionMode)) throw new Error('--selection must be environment or queue');

function processAlive(pid) {
  if (!(pid > 0)) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

const evidence = createRuntimeEvidence({
  directory: dbPath === ':memory:' ? null : join(dirname(resolve(dbPath)), 'runtime'),
  mode: playbackMode === 'real' && providerMode === 'real' ? 'real' : 'synthetic',
  metadata: { playbackPipeline: 'media-handoff-v1' },
  // The report cannot carry its own failures until a later write lands, so the
  // live process is told directly. Codes only: no paths, no secrets.
  onWriteFailure: health => process.stderr.write(`fishfm-core: runtime evidence write failed (code=${health.lastError}, failures=${health.failures})\n`),
});
const onLog = (entry) => {
  evidence.event(entry);
  // Diagnostics only; never log credentials or resolved media URLs.
  // Progress is the highest-volume event by far and the evidence file already
  // keeps it. On Windows a pipe write is synchronous, so an unread stderr pipe
  // would block the whole Core once its buffer fills; skipping progress keeps
  // the diagnostic stream small without losing the evidence.
  if (entry.event === 'progress') return;
  const started = performance.now();
  process.stderr.write(`fishfm-core: ${JSON.stringify(entry)}\n`);
  const stderrMs = performance.now() - started;
  // A Windows pipe write is synchronous; a slow reader blocks the whole Core.
  if (stderrMs >= 20) evidence.event({ type: 'slow-op', op: 'stderr-write', durationMs: Math.round(stderrMs) });
};

let store = null;
const lifecycleController = new AbortController();
let exitGuard = null;
let ownerTimer = null;
const requestShutdown = (reason) => {
  if (lifecycleController.signal.aborted) return;
  evidence.event({ type: 'core-shutdown-signal', source: reason });
  lifecycleController.abort();
  exitGuard = setTimeout(() => {
    try { evidence.close(); } catch { /* best effort before hard exit */ }
    try { store?.close(); } catch { /* best effort before hard exit */ }
    process.exit(process.exitCode ?? 0);
  }, 2200);
  exitGuard.unref?.();
};
const onSigTerm = () => requestShutdown('sigterm');
const onSigInt = () => requestShutdown('sigint');
const onStdinEnd = () => requestShutdown('stdin-end');
const onStdinClose = () => requestShutdown('stdin-close');
process.once('SIGTERM', onSigTerm);
process.once('SIGINT', onSigInt);
process.stdin.once('end', onStdinEnd);
process.stdin.once('close', onStdinClose);
if (ownerPid > 0) {
  if (!processAlive(ownerPid)) requestShutdown('owner-gone');
  else {
    ownerTimer = setInterval(() => {
      if (!processAlive(ownerPid)) requestShutdown('owner-gone');
    }, 1500);
    ownerTimer.unref?.();
  }
}
try {
  const canPersistCredentials = providerMode === 'real' && ['win32', 'darwin'].includes(process.platform) && dbPath !== ':memory:';
  let providerRegistry;
  let platformsFacade;
  if (canPersistCredentials) {
    store = new MusicStore(dbPath);
    const credentials = createPlatformCredentials({ directory: join(dirname(resolve(dbPath)), 'credentials') });
    providerRegistry = buildProviderRegistry({
      adapters: { netease: { endpoints: neteaseEndpoints() },
        qq: { transport: createQQCommunityTransport({ credentials, getNetworkSettings: () => networkProxyView(store) }) } },
      credentials, store, onLog,
    });
    platformsFacade = createProviderFacade({ registry: providerRegistry, store, onLog });
  }
  await runCoreHost({
    dbPath,
    playbackMode,
    selectionMode,
    signal: lifecycleController.signal,
    ...(providerMode === 'fake' ? { provider: new FakeProvider() } : {}),
    ...(store ? { store, providerRegistry, platformsFacade, accountIsolation: true } : {}),
    onLog,
  });
} catch (error) {
  // Report startup failures through the protocol before exiting. Never forward
  // the exception message/stack: dependencies and credentials may include paths.
  const code = ['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'].includes(error?.code) ? 'dependency_missing' : 'core_start_failed';
  process.stdout.write(`${JSON.stringify({ type: 'startup-error', error: { code } })}\n`);
  process.stderr.write(`fishfm-core: startup failed (${code})\n`);
  process.exitCode = 1;
} finally {
  if (ownerTimer) clearInterval(ownerTimer);
  if (exitGuard) clearTimeout(exitGuard);
  process.removeListener('SIGTERM', onSigTerm);
  process.removeListener('SIGINT', onSigInt);
  process.stdin.removeListener('end', onStdinEnd);
  process.stdin.removeListener('close', onStdinClose);
  evidence.close();
  store?.close();
  process.stdin.pause();
  process.stdin.unref?.();
  // Guard against any lingering third-party handle keeping the process alive
  // after teardown has already completed.
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref?.();
}
