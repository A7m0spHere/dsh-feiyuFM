// Deterministic UI poll workload: real controller, authenticated handler and
// Core dispatch, in-memory library, no browser, account, model or audio output.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { createCoreHost } from '../../src/core-host.mjs';
import { FakeProvider } from '../../src/fakes.mjs';
import { createSettingsHandler } from '../../src/ui/dsh-settings.mjs';

const client = readFileSync(new URL('../../src/ui/dsh-client.js', import.meta.url), 'utf8');
async function probe(size) {
  const replies = new Map();
  const host = createCoreHost({ playbackMode: 'fake', provider: new FakeProvider(), stateIntervalMs: 60000,
    output: { write(line) { const value = JSON.parse(line); if (value.id) replies.set(value.id, value); } } });
  let controller, serial = 0, notifications = 0;
  const calls = {};
  const track = i => ({ provider: 'netease', providerTrackId: String(i), title: 'Song ' + i, artist: 'Artist', durationMs: 180000 });
  try {
    await host.start();
    const { store, core } = host;
    store.transaction(() => {
      for (let i = 0; i < size; i++) {
        store.upsertTrack(track(i), 1000);
        store.addEnvironmentEntry({ track: track(i), source: 'liked' }, 1000);
      }
    });
    core.dispatch({ type: 'requestTrack', track: track(0), commandId: 'play' });
    await core.waitForIdle();
    const api = createSettingsHandler({ async start() {}, async request(message) {
      const id = String(++serial);
      calls[message.type] = (calls[message.type] ?? 0) + 1;
      await host.handle({ ...message, id });
      const value = replies.get(id);
      replies.delete(id);
      assert.equal(value?.ok, true);
      return value;
    } });
    let bundle;
    runInNewContext(client, {
      window: { __ModuleLoader__: { load(m) { bundle = m.factory(() => ({})); } } },
      document: { hidden: false }, AbortController, setTimeout, clearTimeout,
      setInterval: () => 1, clearInterval() {},
    });
    bundle.apply({ connection: { rpc: { call: (_channel, ...args) => api(...args) } }, effect() {},
      slots: { inject(_name, register) { register(); }, register(options) {
        if (options.name === 'main') controller = options.inject().controller;
      } } });
    const unsubscribe = controller.subscribe(() => notifications++);
    await turn();
    assert.equal(controller.getSnapshot().library.total, size);
    const before = notifications;
    for (let i = 1; i <= 27; i++) {
      host.playback.emit({ type: 'progress', playInstanceId: core.state.current.playInstanceId, positionMs: i * 2200 });
      await controller.refresh();
      await turn();
    }
    assert.equal(controller.getSnapshot().snapshot.current.positionMs, 59400);
    const stable = notifications;
    for (let i = 0; i < 5; i++) await controller.refresh();
    await turn();
    unsubscribe();
    return { size, calls, progressNotifications: stable - before, unchangedNotifications: notifications - stable };
  } finally { controller?.dispose(); await host.close(); }
}
for (const size of [267, 10000]) console.log(JSON.stringify(await probe(size)));
