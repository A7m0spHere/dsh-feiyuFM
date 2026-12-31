// Owns the audio host process: spawn, greeting handshake, reconnect and shutdown.
// The supervisor never interprets playback semantics; it only guarantees that a
// protocol-compatible host is reachable and that it dies when this process does.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { PROTOCOL_VERSION, assertHello, playbackError } from './protocol.mjs';
import { PipeTransport } from './transport.mjs';
import { backendForPlatform, candidateCommandLine, requireSupportedPlatform } from './backends.mjs';

const MARKER_PREFIX = 'FISHFM_PLAYBACK_';
const DIAGNOSTIC_LIMIT = 40;
const MAX_LINE_CHARS = 4096;

// Keep the recent failure context, not the entire lifetime of the host.
function remember(lines, text) {
  if (lines.length >= DIAGNOSTIC_LIMIT) lines.shift();
  lines.push(text.slice(0, MAX_LINE_CHARS));
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      resolve(child.exitCode !== null || child.signalCode !== null);
    }, Math.max(0, timeoutMs));
    timer.unref?.();
    function onExit() {
      clearTimeout(timer);
      resolve(true);
    }
    child.once('exit', onExit);
  });
}

export class PlaybackSupervisor {
  constructor({
    pipeName = `fishfm-playback-${randomUUID()}`,
    ownerPid = process.pid,
    protocol = PROTOCOL_VERSION,
    startupTimeoutMs = 20000,
    greetTimeoutMs = 5000,
    connectTimeoutMs = 5000,
    reconnectDelayMs = 120,
    onMessage = () => {},
    onHostClose = () => {},
    onLog = () => {},
    platform = process.platform,
    backend = null,
  } = {}) {
    this.backend = backend ?? backendForPlatform(platform);
    this.pipeName = pipeName;
    this.ownerPid = ownerPid;
    this.protocol = protocol;
    this.startupTimeoutMs = startupTimeoutMs;
    this.greetTimeoutMs = greetTimeoutMs;
    this.connectTimeoutMs = connectTimeoutMs;
    this.reconnectDelayMs = reconnectDelayMs;
    this.onMessage = onMessage;
    this.onHostClose = onHostClose;
    this.onLog = onLog;
    this.platform = platform;

    this.child = null;
    this.transport = null;
    this.hello = null;
    this.hostState = null;
    this.candidateIndex = 0;
    this.spawnCount = 0;
    this.disposed = false;
    this._disposePromise = null;
    this._disposeController = new AbortController();
    this.generation = 0;
    this.diagnostics = [];
    this.markers = [];
    this._greeting = false;
    this._buffer = [];
    this._helloWaiter = null;
    this._expectingClose = false;
    this._ensuring = null;
  }

  get pid() { return this.hello?.pid ?? this.child?.pid ?? null; }

  get alive() { return Boolean(this.child) && this.child.exitCode === null; }

  get connected() { return Boolean(this.transport?.connected) && Boolean(this.hello); }

  diagnosticText() {
    return this.diagnostics.length ? this.diagnostics.join(' | ') : 'no audio host output captured';
  }

  /**
   * Starts or reuses a host and returns its greeting payload.
   *
   * Concurrent callers share one attempt: without that, two commands issued
   * back to back can both decide the host is missing, spawn two processes and
   * tear down each other's socket. A live process whose socket is not up yet
   * (normal during startup) is retried to a deadline instead of failing once.
   */
  async ensureHost() {
    if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
    requireSupportedPlatform(this.platform);
    if (this.alive && this.connected) return this.hello;
    if (this._ensuring) return this._ensuring;
    this._ensuring = this._ensureHostOnce().finally(() => { this._ensuring = null; });
    return this._ensuring;
  }

  async _ensureHostOnce() {
    if (this.alive) {
      const deadline = Date.now() + this.startupTimeoutMs;
      let lastError = null;
      while (Date.now() < deadline) {
        if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
        if (!this.alive) break;
        try {
          await this._connectAndGreet();
          return this.hello;
        } catch (error) {
          if (error.code === 'protocol_mismatch') throw error;
          lastError = error;
          this._teardownConnection(playbackError('pipe_closed', 'Retrying the audio host connection', { retryable: true }));
          await delay(this.reconnectDelayMs, undefined, { signal: this._disposeController.signal }).catch(() => {});
        }
      }
      if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
      if (this.alive) {
        throw playbackError('host_unavailable',
          `Audio host did not answer on IPC endpoint ${this.pipeName} within ${this.startupTimeoutMs} ms: ${lastError?.message ?? 'no response'}`,
          { retryable: true });
      }
    }
    if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
    this._teardownConnection(playbackError('pipe_closed', 'Audio host was replaced', { retryable: true }));
    this.child = null;
    this.hello = null;
    await this._spawnHost();
    return this.hello;
  }

  async _spawnHost() {
    if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
    const candidates = this.backend.candidates ?? [];
    if (!candidates.length) throw playbackError('host_unavailable', 'No audio host candidate is configured');
    const failures = [];
    for (let attempt = 0; attempt < candidates.length; attempt += 1) {
      if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
      const candidate = candidates[this.candidateIndex % candidates.length];
      this.candidateIndex += 1;
      try {
        await this._spawnCandidate(candidate);
        if (this.disposed) {
          this._killChild();
          throw playbackError('host_unavailable', 'Playback supervisor was disposed');
        }
        remember(this.markers, `shell:${candidate.label}`);
        return;
      } catch (error) {
        failures.push(`${candidate.label}: ${error.message}`);
        remember(this.diagnostics, `${candidate.label} failed: ${error.message}`);
        this._killChild();
        if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
      }
    }
    throw playbackError('host_unavailable',
      `Could not start an audio host (${failures.join('; ')}). ${this.diagnosticText()}`, { retryable: true });
  }

  async _spawnCandidate(candidate) {
    if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
    const context = { pipeName: this.pipeName, ownerPid: this.ownerPid, protocol: this.protocol };
    const { command, args, env } = candidateCommandLine(this.backend, candidate, context);
    const executable = candidate.resolveCommand
      ? await candidate.resolveCommand({ env, signal: this._disposeController.signal, timeout: this.startupTimeoutMs })
      : command;
    if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
    const child = spawn(executable, args, {
      windowsHide: true,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });
    if (this.disposed) {
      try { child.kill(); } catch { /* Already gone. */ }
      throw playbackError('host_unavailable', 'Playback supervisor was disposed');
    }
    this.child = child;
    this.spawnCount += 1;
    this.generation += 1;
    // The native socket can become ready just after the first ENOENT.
    // Wake only one retry early. The protocol greeting remains authoritative.
    const ready = this.backend.readyMarker ? new AbortController() : null;
    this._attachOutput(child, ready);
    let readyConsumed = false;

    let spawnFailure = null;
    child.once('error', (error) => { spawnFailure = error; });
    child.once('exit', (code) => {
      remember(this.diagnostics, `host exited with code ${String(code)}`);
      if (this.child === child) {
        // macOS may deliver child exit before the socket's close event.
        // Teardown suppresses the latter, so forward an unreported loss only
        // after detaching the old child and transport. Recovery may spawn now.
        const notify = this.hello && this.transport && !this.transport.closed;
        const loss = playbackError('playback_host_lost', `Audio host exited with code ${String(code)}`, { retryable: true });
        this.child = null;
        this.hello = null;
        this._teardownConnection(loss);
        if (notify) this._handleClose(loss);
      }
    });

    const deadline = Date.now() + this.startupTimeoutMs;
    let lastError = null;
    while (Date.now() < deadline) {
      if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
      if (spawnFailure) throw playbackError('host_unavailable', `Could not spawn ${candidate.label}: ${spawnFailure.message}`, { retryable: true });
      if (child.exitCode !== null || child.signalCode !== null) {
        throw playbackError('host_unavailable', `Audio host exited during startup with code ${String(child.exitCode)}`, { retryable: true });
      }
      try {
        await this._connectAndGreet();
        if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
        return;
      } catch (error) {
        if (this.disposed) throw playbackError('host_unavailable', 'Playback supervisor was disposed');
        lastError = error;
        if (error.code === 'protocol_mismatch') throw error;
      }
      const signal = ready && !readyConsumed
        ? AbortSignal.any([this._disposeController.signal, ready.signal])
        : this._disposeController.signal;
      await delay(this.reconnectDelayMs, undefined, { signal }).catch(() => {});
      if (ready?.signal.aborted) readyConsumed = true;
    }
    throw playbackError('host_unavailable',
      `Audio host did not answer on IPC endpoint ${this.pipeName} within ${this.startupTimeoutMs} ms: ${lastError?.message ?? 'no response'}`,
      { retryable: true });
  }

  async _connectAndGreet() {
    this._teardownConnection(playbackError('pipe_closed', 'Superseded by a new connection', { retryable: true }));
    const transport = new PipeTransport({
      name: this.pipeName,
      platform: this.platform,
      onMessage: (message) => this._handleMessage(message),
      onClose: (error) => this._handleClose(error),
    });
    await transport.connect({ timeoutMs: this.connectTimeoutMs }).catch((error) => {
      // Startup ENOENT is expected until the host creates its IPC endpoint; report it as
      // retryable so callers keep waiting instead of surfacing a hard failure.
      throw playbackError('host_unavailable', error.message, { retryable: true });
    });
    this.transport = transport;
    this._greeting = true;
    this._buffer = [];
    try {
      const hello = await this._waitForHello();
      assertHello(hello, this.protocol);
      this.hello = hello;
      this._greeting = false;
      const buffered = this._buffer;
      this._buffer = [];
      for (const message of buffered) this._deliver(message);
    } catch (error) {
      this._greeting = false;
      this._buffer = [];
      transport.fail(error.code === 'protocol_mismatch'
        ? error
        : playbackError('host_unavailable', 'Audio host did not greet this client', { retryable: true }));
      this.transport = null;
      throw error.code === 'protocol_mismatch'
        ? error
        : playbackError('host_unavailable', `Audio host greeting failed: ${error.message}`, { retryable: true });
    }
    return this.hello;
  }

  _waitForHello() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._helloWaiter = null;
        reject(playbackError('host_unavailable', 'Audio host did not greet this client in time', { retryable: true }));
      }, this.greetTimeoutMs);
      this._helloWaiter = (hello) => {
        clearTimeout(timer);
        this._helloWaiter = null;
        resolve(hello);
      };
    });
  }

  _handleMessage(message) {
    if (this._greeting) {
      if (message.type === 'hello') this._helloWaiter?.(message);
      else this._buffer.push(message);
      return;
    }
    if (message.type === 'hello') return;
    this._deliver(message);
  }

  _deliver(message) {
    if (message.type === 'state') this.hostState = message;
    try {
      this.onMessage(message);
    } catch { /* Listener faults must not break the supervisor. */ }
  }

  _handleClose(error) {
    if (this._expectingClose || this.disposed) return;
    this.onHostClose(error);
  }

  _teardownConnection(reason) {
    if (!this.transport) return;
    this._expectingClose = true;
    try {
      this.transport.close({ reason });
    } finally {
      this._expectingClose = false;
      this.transport = null;
      this.hello = null;
    }
  }

  _attachOutput(child, ready) {
    for (const [stream, name] of [[child.stdout, 'out'], [child.stderr, 'err']]) {
      if (!stream) continue;
      let buffer = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        // Cap partial lines too. A host can write diagnostics without a
        // newline; never interpret the truncated tail as another marker.
        for (let offset = 0; offset < chunk.length;) {
          const end = chunk.indexOf('\n', offset);
          const limit = offset + MAX_LINE_CHARS - buffer.length;
          buffer += chunk.slice(offset, Math.min(end < 0 ? chunk.length : end, limit));
          if (end < 0) break;
          offset = end + 1;
          const line = buffer.trim();
          buffer = '';
          if (!line) continue;
          remember(this.diagnostics, `${name}: ${line}`);
          if (line.includes(MARKER_PREFIX)) remember(this.markers, line);
          if (ready && line.startsWith(this.backend.readyMarker)) ready.abort();
          try { this.onLog({ stream: name, line }); } catch { /* Diagnostics only. */ }
        }
      });
      stream.on('error', () => { /* The exit handler reports the real failure. */ });
    }
  }

  request(command, options = {}) {
    if (this.disposed) {
      return Promise.reject(playbackError('host_unavailable', 'Playback supervisor was disposed'));
    }
    return this.ensureHost().then((hello) => {
      if (!this.transport?.connected) {
        throw playbackError('pipe_closed', 'Audio host pipe is not connected', { retryable: true });
      }
      return this.transport.request({ ...command, host: hello.pid }, options);
    });
  }

  _killChild() {
    const child = this.child;
    this.child = null;
    this.hello = null;
    this._teardownConnection(playbackError('pipe_closed', 'Audio host was stopped', { retryable: true }));
    if (child && child.exitCode === null) {
      try { child.kill(); } catch { /* Already gone. */ }
    }
  }

  /** Stops the host. Used by plugin teardown and by tests. */
  dispose({ shutdownTimeoutMs = 500, gracefulTimeoutMs = 600, killTimeoutMs = 400 } = {}) {
    if (this._disposePromise) return this._disposePromise;
    this.disposed = true;
    this._disposeController.abort();
    const run = (async () => {
      const child = this.child;
      if (this.transport?.connected) {
        try {
          await this.transport.request({ type: 'shutdown' }, { timeoutMs: shutdownTimeoutMs });
        } catch { /* Fall back to killing the process below. */ }
      }
      this._teardownConnection(playbackError('pipe_closed', 'Supervisor disposed', { retryable: true }));
      this.child = null;
      this.hello = null;
      if (!child) return;
      if (!await waitForExit(child, gracefulTimeoutMs)) {
        remember(this.diagnostics, 'host ignored shutdown; killing it');
        try { child.kill(); } catch { /* Already gone. */ }
        await waitForExit(child, killTimeoutMs);
      }
    })();
    this._disposePromise = run;
    return run;
  }
}
