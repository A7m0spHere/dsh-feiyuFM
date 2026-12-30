import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCoreHost } from '../src/core-host.mjs';
import { FakeProvider } from '../src/fakes.mjs';
import { createSettingsHandler } from '../src/ui/dsh-settings.mjs';
import { css } from '../src/ui/client/styles.mjs';
import { lyricStreamPlan, companionNote } from '../src/ui/client/presentation.mjs';

function fixture(call, storage = new Map(), layoutEffects = null, passiveEffects = null) {
  const registrations = [], effects = [], styles = [];
  const intervals = new Set();
  const windowListeners = new Map(), documentListeners = new Map();
  const document = {
    elementFromPoint: () => null,
    hidden: false, activeElement: { focus() {} }, createElement: () => ({ dataset: {}, remove() { styles.pop(); } }),
    head: { appendChild(el) { styles.push(el); } },
    addEventListener(name, fn) { if (!documentListeners.has(name)) documentListeners.set(name, new Set()); documentListeners.get(name).add(fn); },
    removeEventListener(name, fn) { documentListeners.get(name)?.delete(fn); },
  };
  const localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  const hooks = new Map();
  let activeHooks = null, cursor = 0;
  let bundle;
  const React = {
    createElement(type, props, ...children) {
      if (typeof type !== 'function') return { type, props: props || {}, children: children.flat(Infinity) };
      const parentHooks = activeHooks, parentCursor = cursor;
      const instanceKey = `${type.name}:${props?.key ?? ''}`;
      activeHooks = hooks.get(instanceKey) ?? []; cursor = 0;
      const tree = type({ ...props, children: children.flat(Infinity) });
      hooks.set(instanceKey, activeHooks);
      activeHooks = parentHooks; cursor = parentCursor;
      return tree;
    },
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    useState(initial) {
      const index = cursor++;
      const state = activeHooks;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], next => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
    },
    useRef(initial) { const index = cursor++; const state = activeHooks; if (!(index in state)) state[index] = { current: initial }; return state[index]; },
    useMemo: create => create(), useLayoutEffect(fn) { layoutEffects?.push(fn); }, useEffect(fn) { passiveEffects?.push(fn); }, useId: () => `rate-${cursor++}`, Fragment: 'fragment',
  };
  runInNewContext(readFileSync(new URL('../src/ui/dsh-client.js', import.meta.url), 'utf8'), {
    window: { localStorage,
      addEventListener(name, handler) { if (!windowListeners.has(name)) windowListeners.set(name, new Set()); windowListeners.get(name).add(handler); },
      removeEventListener(name, handler) { windowListeners.get(name)?.delete(handler); },
      __ModuleLoader__: { load(value) { bundle = value.factory(name => { assert.equal(name, 'react'); return React; }); } } },
    document,
    AbortController, setTimeout, clearTimeout, ResizeObserver: class { observe() {} disconnect() {} },
    setInterval(fn) { intervals.add(fn); return fn; }, clearInterval(fn) { intervals.delete(fn); },
  });
  bundle.apply({ connection: { rpc: { call } }, layout: { selectPanel() {} },
    effect(fn) { effects.push(fn()); }, slots: {
      inject(_name, fn) { fn(); }, register(options, component) { registrations.push({ options, component }); return () => {}; },
    } });
  const panel = registrations.find(r => r.options.name === 'main');
  const overlay = registrations.find(r => r.options.name === 'shell.overlay');
  const spectrum = registrations.find(r => r.options.id === 'fishfm.spectrum');
  const controller = panel.options.inject().controller;
  const renderComponent = (registration, props = {}) => {
    activeHooks = hooks.get(registration.component) ?? [];
    cursor = 0;
    const tree = registration.component({ ...registration.options.inject?.(), ...props,
      usePanelInfo: selector => { assert.equal(typeof selector, 'function', 'DSH root hooks require a selector'); return selector({ activePanelId: props.activePanelId ?? null }); } });
    hooks.set(registration.component, activeHooks);
    activeHooks = null;
    return tree;
  };
  return { registrations, controller, intervals, styles, storage, windowListeners,
    setHidden(hidden) { document.hidden = hidden; documentListeners.get('visibilitychange')?.forEach(fn => fn()); },
    dispatchStorage(key, area = localStorage) { windowListeners.get('storage')?.forEach(handler => handler({ key, storageArea: area })); },
    render: props => renderComponent(panel, props),
    renderOverlay: props => renderComponent(overlay, props),
    renderSpectrum: props => renderComponent(spectrum, props),
    dispose() { effects.forEach(fn => fn()); },
  };
}
const snapshot = (revision, humanPlayback = true) => ({ revision, settings: {
  listening: true, humanPlayback, discovery: true, discoveryRate: .2, strategy: 'normal',
}, paused: true, current: null, queue: [], status: 'idle' });
const state = value => ({ ok: true, value: { snapshot: value, platforms: {} } });
const tick = () => new Promise(resolve => setImmediate(resolve));

test('keyboard and native range changes do not submit a seek during a pointer drag', async () => {
  const seeks = [];
  let current = { ...snapshot(1), status: 'paused', playbackCapabilities: { seek: true },
    current: { playInstanceId: 'timeline-track', positionMs: 22_000,
      track: { provider: 'netease', providerTrackId: '1', durationMs: 180_000 } } };
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/command' && payload.type === 'seek') {
      seeks.push(payload.positionMs);
      current = { ...current, revision: current.revision + 1, current: { ...current.current, positionMs: payload.positionMs } };
    }
    return state(current);
  });
  const render = () => all(f.render());
  const slider = () => render().find(node => node.props['aria-label'] === '播放进度').props;
  const bar = () => render().find(node => node.props.className === 'fm-seek').props;
  const pressEnd = () => {
    let handled = false;
    slider().onKeyDown({ key: 'End', preventDefault: () => { handled = true; } });
    if (!handled) slider().onChange({ currentTarget: { valueAsNumber: 179_999 } });
    return handled;
  };
  const pointer = { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 90, preventDefault() {},
    currentTarget: { setPointerCapture() {}, matches: () => false, getBoundingClientRect: () => ({ left: 20, width: 100 }) } };
  try {
    await f.controller.refresh();
    bar().onPointerDown(pointer);
    assert.equal(pressEnd(), true, 'End must not invoke the browser default while dragging');
    slider().onChange({ currentTarget: { valueAsNumber: 144_000 } });
    assert.deepEqual(seeks, []);

    bar().onPointerUp(pointer);
    await tick();
    assert.deepEqual(seeks, [126_000]);

    assert.equal(pressEnd(), true);
    await tick();
    assert.deepEqual(seeks, [126_000, 179_999]);
  } finally { f.dispose(); }
});

test('volume writes retain the last drag position while allowing pause and rejecting stale replies', async () => {
  const writes = [];
  const initial = { ...snapshot(1), paused: false, status: 'playing' };
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/command' && payload.type === 'setVolume') {
      return new Promise(resolve => writes.push({ value: payload.value, resolve }));
    }
    if (endpoint === 'fishfm/command' && payload.type === 'pause') return state({ ...snapshot(3), commandVersion: 2 });
    return state(initial);
  });
  try {
    await f.controller.refresh();
    const first = f.controller.command('setVolume', 0.2);
    await f.controller.command('setVolume', 0.4);
    await f.controller.command('setVolume', 0.8);
    assert.equal(writes.length, 1);
    assert.equal(f.controller.getSnapshot().volumePending, 0.8);
    assert.equal(all(f.render()).find(node => node.props['aria-label'] === '音量').props.disabled, false);
    await f.controller.command('pause');
    writes[0].resolve(state({ ...initial, revision: 2, settings: { ...initial.settings, volume: 0.2 } }));
    await tick();
    assert.equal(writes.length, 2);
    assert.equal(writes[1].value, 0.8);
    writes[1].resolve(state({ ...snapshot(4), commandVersion: 2, settings: { ...snapshot(4).settings, volume: 0.8 } }));
    await first;
    assert.equal(f.controller.getSnapshot().volumePending, null);
    assert.equal(f.controller.getSnapshot().snapshot.paused, true);
    assert.equal(all(f.render()).find(node => node.props['aria-label'] === '音量').props.value, 80);
  } finally { f.dispose(); }
});

test('the inline volume control supports legacy snapshots, zero mute and restoring the last level', async () => {
  let value = snapshot(1);
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/command') {
      assert.equal(payload.type, 'setVolume');
      value = { ...value, revision: value.revision + 1, settings: { ...value.settings,
        volume: payload.value > 0 ? payload.value : value.settings.volume, humanPlayback: payload.value > 0 } };
    }
    return state(value);
  });
  try {
    await f.controller.refresh();
    let slider = all(f.render()).find(node => node.props['aria-label'] === '音量');
    assert.equal(slider.props.value, 35);
    slider.props.onChange({ target: { value: '58' } });
    await tick();
    all(f.render()).find(node => node.props['aria-label'] === '静音').props.onClick();
    await tick();
    assert.equal(all(f.render()).find(node => node.props['aria-label'] === '音量').props.value, 0);
    all(f.render()).find(node => node.props['aria-label'] === '恢复音量').props.onClick();
    await tick();
    slider = all(f.render()).find(node => node.props['aria-label'] === '音量');
    assert.equal(slider.props.value, 58);
    assert.equal(value.settings.humanPlayback, true);
  } finally { f.dispose(); }
});

test('dragging through a queued positive level to zero retains that level in the mute command', async () => {
  const requests = [];
  const f = fixture(async (_channel, endpoint, payload) => endpoint === 'fishfm/command'
    ? new Promise(resolve => requests.push({ payload, resolve })) : state(snapshot(1)));
  try {
    await f.controller.refresh();
    const writing = f.controller.command('setVolume', 0.2);
    await f.controller.command('setVolume', 0.87);
    await f.controller.command('setVolume', 0);
    requests[0].resolve(state({ ...snapshot(2), settings: { ...snapshot(2).settings, volume: 0.2 } }));
    await tick();
    assert.equal(requests[1].payload.value, 0);
    assert.equal(requests[1].payload.previousVolume, 0.87);
    requests[1].resolve(state({ ...snapshot(3, false), settings: { ...snapshot(3, false).settings, volume: 0.87 } }));
    await writing;
    assert.equal(f.controller.getSnapshot().snapshot.settings.volume, 0.87);
    assert.equal(f.controller.getSnapshot().snapshot.settings.humanPlayback, false);
  } finally { f.dispose(); }
});

test('failed volume RPC restores the confirmed value and leaves the control available for retry', async () => {
  let fail = true;
  const f = fixture(async (_channel, endpoint) => endpoint === 'fishfm/command' && fail
    ? { ok: false, error: { code: 'invalid_command', message: '音量未保存' } } : state(snapshot(2)));
  try {
    await f.controller.refresh();
    await f.controller.command('setVolume', 0.9);
    assert.equal(f.controller.getSnapshot().volumePending, null);
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.equal(all(f.render()).find(node => node.props['aria-label'] === '音量').props.value, 35);
    assert.match(f.controller.getSnapshot().volumeError, /音量未保存/);
    fail = false;
    await f.controller.command('setVolume', 0.35);
    assert.equal(f.controller.getSnapshot().volumeError, '');
  } finally { f.dispose(); }
});

test('lyrics recover from platform and DSH 503 responses without another state read or command', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const track = { provider: 'netease', providerTrackId: '5031' };
  const calls = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push([endpoint, payload.track]);
    if (calls.length === 1) return { ok: false, error: { code: 'provider_failure', details: { httpStatus: 200, platformCode: 503 } } };
    if (calls.length === 2) throw new Error('transport failure for /api/fishfm/lyrics: HTTP 503');
    return { ok: true, value: { lyrics: { status: 'synced', lines: [] } } };
  });
  try {
    const read = f.controller.readLyrics(track, new AbortController().signal);
    const expected = assert.doesNotReject(read);
    await tick();
    t.mock.timers.tick(599); await tick();
    assert.equal(calls.length, 1);
    t.mock.timers.tick(1); await tick();
    assert.equal(calls.length, 2);
    t.mock.timers.tick(1500); await expected;
    assert.equal((await read).status, 'synced');
    assert.deepEqual(calls, Array(3).fill(['fishfm/lyrics', track]));
  } finally { f.dispose(); t.mock.timers.reset(); }
});

test('lyrics bound persistent 503s, respect cancellation and never retry other errors or valid empty data', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const track = { provider: 'qq', providerTrackId: 'abc' };
  const unavailable = { code: 'provider_failure', details: { httpStatus: 503 } };
  let calls = 0, error = unavailable;
  const f = fixture(async () => {
    calls++;
    return error ? { ok: false, error } : { ok: true, value: { lyrics: { status: 'unavailable' } } };
  });
  try {
    const failed = assert.rejects(f.controller.readLyrics(track), { code: 'lyrics_service_unavailable' });
    await tick(); t.mock.timers.tick(600); await tick(); t.mock.timers.tick(1500); await failed;
    assert.equal(calls, 3);
    const request = new AbortController();
    const cancelled = assert.rejects(f.controller.readLyrics(track, request.signal), { code: 'lyrics_cancelled' });
    await tick(); request.abort(); await cancelled;
    t.mock.timers.tick(30_000); await tick();
    assert.equal(calls, 4);
    for (error of [{ code: 'login_required', details: { httpStatus: 503 } },
      { code: 'rate_limited', details: { httpStatus: 429 } }, { code: 'stale_track' },
      { code: 'provider_failure', details: { httpStatus: 403 }, message: 'song 503' }]) {
      await assert.rejects(f.controller.readLyrics(track), e => e === error);
    }
    error = null;
    assert.equal((await f.controller.readLyrics(track)).status, 'unavailable');
    assert.equal(calls, 9);
    error = unavailable;
    const disposed = assert.rejects(f.controller.readLyrics(track), { code: 'lyrics_cancelled' });
    await tick(); f.dispose(); await disposed;
    t.mock.timers.tick(30_000); await tick();
    assert.equal(calls, 10);
  } finally { f.dispose(); t.mock.timers.reset(); }
});

test('lyrics reads abort even when RPC ignores the signal and seek passes instance/position without blocking pause', async () => {
  let release;
  const calls = [];
  const initial = { ...snapshot(1), current: { playInstanceId: 'lyric-instance', track: { provider: 'netease', providerTrackId: '1', durationMs: 100000 }, positionMs: 1000 }, status: 'playing', paused: false };
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint === 'fishfm/lyrics') return new Promise(() => {});
    if (endpoint === 'fishfm/command' && payload.type === 'seek') return new Promise(resolve => { release = resolve; });
    return state(endpoint === 'fishfm/command' ? { ...initial, revision: 3, paused: true, status: 'paused' } : initial);
  });
  try {
    await f.controller.refresh();
    const request = new AbortController();
    const read = f.controller.readLyrics(initial.current.track, request.signal); request.abort();
    await assert.rejects(read, error => error.code === 'lyrics_cancelled');
    const seeking = f.controller.command('seek', { playInstanceId: 'lyric-instance', positionMs: 2000 });
    await tick();
    assert.equal(calls.find(row => row.payload?.type === 'seek').payload.positionMs, 2000);
    assert.equal(calls.find(row => row.payload?.type === 'seek').payload.playInstanceId, 'lyric-instance');
    await f.controller.command('pause');
    release(state({ ...initial, revision: 2 })); await seeking;
    assert.equal(f.controller.getSnapshot().snapshot.paused, true);
    assert.equal(f.controller.getSnapshot().busy, false);
  } finally { f.dispose(); }
});

const GUIDE_KEY = 'fishfm.guide.v1';
function guideFixture(options = {}, storage = new Map()) {
  const calls = [];
  const data = { snapshot: snapshot(1), platforms: { netease: { installed: true, account: { status: 'login_required' } } },
    library: { total: 0, tracks: [] }, ...options };
  const profile = { insights: { statistics: { observedStarts: 0 }, profile: { artists: [], tracks: [] }, feedback: { liked: 0, reduced: 0 }, ...options.insights },
    persona: null };
  const f = fixture(async (_channel, endpoint) => { calls.push(endpoint);
    if (endpoint === 'fishfm/profile') return { ok: true, value: profile };
    return { ok: true, value: { ...data, features: { importSources: true } } };
  }, storage);
  return { ...f, calls, async ready() { await f.controller.refresh(); f.controller.ensureProfile(); await tick(); } };
}

test('first use guide waits for real reads and unfinished guidance can resume after restart', async () => {
  const store = new Map(), f = guideFixture({}, store);
  try {
    assert.equal(f.controller.getSnapshot().guideVisible, false);
    await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().guideVisible, false, 'the existing profile has not arrived');
    f.controller.ensureProfile(); await tick();
    assert.equal(f.controller.getSnapshot().guideVisible, true);
    assert.ok(all(f.render()).some(n => n.children.includes('欢迎使用feiyuFM')));
    assert.deepEqual(JSON.parse(store.get(GUIDE_KEY)), { version: 1, status: 'started' });
    assert.deepEqual(f.calls, ['fishfm/state', 'fishfm/profile'], 'the guide introduces no extra requests');
  } finally { f.dispose(); }
  const restarted = guideFixture({}, store);
  try { await restarted.ready(); assert.equal(restarted.controller.getSnapshot().guideVisible, true, 'unfinished fresh-user guidance resumes without erasing the versioned record'); }
  finally { restarted.dispose(); }
});

test('guide routes connect and import to the actual expanded account controls and returns without playback', async () => {
  const f = guideFixture();
  try {
    await f.ready(); const baseline = f.calls.length;
    all(f.render()).find(n => n.props['data-guide-step'] === 'connect').props.onClick();
    let tree = all(f.render());
    assert.equal(tree.find(n => n.type === 'button' && n.children.includes('电台设置')).props['aria-pressed'], true);
    assert.equal(tree.find(n => n.props['data-tile-id'] === 'library').props['data-size'], 'standard');
    assert.equal(tree.some(n => n.props.className?.includes('fm-platform-details')), false, 'account controls open directly without double disclosure');
    assert.ok(tree.some(n => n.props['data-guide-login'] && n.children.includes('扫码登录')));
    tree.find(n => n.props['data-guide-step'] === 'import').props.onClick(); tree = all(f.render());
    assert.ok(tree.some(n => n.children.includes('任选一个音乐平台扫码，登录后导入参考歌曲。')));
    tree.find(n => n.props['data-guide-step'] === 'listen').props.onClick(); tree = all(f.render());
    assert.equal(tree.find(n => n.type === 'button' && n.children.includes('正在听')).props['aria-pressed'], true);
    assert.ok(tree.some(n => n.props.role === 'status' && n.children.some(s => typeof s === 'string' && s.includes('喜欢／少推荐'))));
    assert.equal(f.calls.length, baseline, 'guide navigation cannot login, list playlists, import, warm models or play');
    assert.equal(f.controller.getSnapshot().snapshot.paused, true);
    // The expanded library tile stays manually collapsible after a guide jump.
    tree.find(n => n.props['aria-label'] === '收起输入与连接').props.onClick({ stopPropagation() {} });
    assert.equal(all(f.render()).find(n => n.props['data-tile-id'] === 'library').props['data-size'], 'compact');
  } finally { f.dispose(); }
});

for (const status of ['skipped', 'completed']) test(`guide ${status} persists through Core refresh and client restart and can be reopened explicitly`, async () => {
  const store = new Map(), f = guideFixture({}, store);
  try {
    await f.ready();
    all(f.render()).find(n => n.type === 'button' && n.children.includes(status === 'skipped' ? '跳过引导' : '完成引导')).props.onClick();
    await f.controller.refresh(); assert.equal(f.controller.getSnapshot().guideVisible, false);
    assert.equal(JSON.parse(store.get(GUIDE_KEY)).status, status);
  } finally { f.dispose(); }
  const restarted = guideFixture({}, store);
  try {
    await restarted.ready(); assert.equal(restarted.controller.getSnapshot().guideVisible, false);
    all(restarted.render()).find(n => n.type === 'button' && n.children.includes('电台设置')).props.onClick();
    all(restarted.render()).find(n => n.type === 'button' && n.children.includes('打开使用指南')).props.onClick();
    const tree = all(restarted.render());
    assert.equal(restarted.controller.getSnapshot().guideVisible, true);
    assert.equal(tree.find(n => n.type === 'button' && n.children.includes('正在听')).props['aria-pressed'], true);
  } finally { restarted.dispose(); }
});

for (const [name, options] of [
  ['library', { library: { total: 8, tracks: [] } }],
  ['authorized account', { platforms: { netease: { installed: true, account: { status: 'authorized' } } } }],
  ['expired account', { platforms: { netease: { installed: true, account: { status: 'expired' } } } }],
  ['history', { insights: { statistics: { observedStarts: 3 } } }],
  ['saved preferences', { insights: { profile: { artists: [{ name: 'Fixture' }], tracks: [] } } }],
]) test(`upgrade with ${name} does not automatically show the guide`, async () => {
  const f = guideFixture(options);
  try { await f.ready(); assert.equal(f.controller.getSnapshot().guideVisible, false); assert.equal(f.controller.getSnapshot().guideStatus, 'existing');
    if (name === 'authorized account') { f.controller.openGuide();
      all(f.render()).find(n => n.props['data-guide-step'] === 'connect').props.onClick();
      assert.ok(all(f.render()).some(n => n.children.includes('选择曲库来源并导入参考歌曲。')));
      all(f.render()).find(n => n.props['data-guide-step'] === 'import').props.onClick();
      assert.ok(all(f.render()).some(n => n.props['data-guide-import'] && n.props['aria-label'] === '导入来源')); }
  } finally { f.dispose(); }
});

test('guide waits for a pending library and yields to P0 errors', async () => {
  let finishLibrary, failure = false;
  const f = fixture(async (_c, endpoint) => {
    if (failure) return { ok: false, error: { code: 'dependency_missing', message: '运行依赖缺失' } };
    if (endpoint === 'fishfm/library') return new Promise(resolve => { finishLibrary = resolve; });
    if (endpoint === 'fishfm/profile') return { ok: true, value: { insights: { statistics: { observedStarts: 0 } } } };
    return { ok: true, value: { snapshot: snapshot(1), platforms: { netease: { installed: true, account: { status: 'login_required' } } }, libraryPending: true } };
  });
  try {
    await f.controller.refresh(); f.controller.ensureProfile(); await tick();
    assert.equal(f.controller.getSnapshot().guideVisible, false);
    finishLibrary({ ok: true, value: { library: { total: 0, tracks: [] } } }); await tick();
    assert.equal(f.controller.getSnapshot().guideVisible, true);
    failure = true; await f.controller.refresh();
    const tree = all(f.render());
    assert.equal(tree.some(n => n.children.includes('欢迎使用feiyuFM')), false);
    assert.ok(tree.some(n => n.props.role === 'alert'));
    assert.match(f.controller.getSnapshot().error, /dependency_missing/);
  } finally { f.dispose(); }
});

test('guide storage failure degrades to in-memory dismissal without blocking normal controls', async () => {
  class BlockedStorage extends Map { get() { throw new Error('blocked'); } set() { throw new Error('blocked'); } }
  const f = guideFixture({}, new BlockedStorage());
  try { await f.ready(); assert.equal(f.controller.getSnapshot().guideVisible, true);
    f.controller.closeGuide('skipped'); await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().guideVisible, false);
    await f.controller.command('pause'); assert.equal(f.controller.getSnapshot().connected, true);
  } finally { f.dispose(); }
});

test('guide dismissal synchronizes across same-origin windows and storage listeners clean up', async () => {
  const f = guideFixture();
  try { await f.ready(); f.storage.set(GUIDE_KEY, JSON.stringify({ version: 1, status: 'completed' }));
    f.dispatchStorage(GUIDE_KEY); assert.equal(f.controller.getSnapshot().guideVisible, false);
    await f.controller.refresh(); assert.equal(f.controller.getSnapshot().guideStatus, 'completed');
  } finally { f.dispose(); }
  assert.equal(f.windowListeners.get('storage').size, 0);
});

test('a deferred initial library loads independently while the login button stays usable', async () => {
  let finishLibrary; const calls = [];
  const f = fixture(async (_channel, endpoint) => {
    calls.push(endpoint);
    if (endpoint === 'fishfm/library') return new Promise(resolve => { finishLibrary = resolve; });
    return { ok: true, value: { snapshot: snapshot(1), platforms: { netease: { installed: true } }, libraryPending: true } };
  });
  try {
    await f.controller.refresh(); await tick();
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.equal(f.controller.getSnapshot().libraryBusy, true);
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    assert.ok(all(f.render()).some(n => n.type === 'button' && n.children.includes('扫码登录') && !n.props.disabled));
    await f.controller.refresh();
    assert.equal(calls.filter(e => e === 'fishfm/library').length, 1, 'polling must not repeatedly abort and restart the independent query');
    finishLibrary({ ok: true, value: { library: { total: 3, tracks: [] } } }); await tick();
    assert.equal(f.controller.getSnapshot().library.total, 3);
    assert.equal(f.controller.getSnapshot().libraryBusy, false);
    assert.equal(f.controller.getSnapshot().libraryError, '');
  } finally { f.dispose(); }
});

test('a library RPC that ignores abort times out without disconnecting login and permits retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let hang = true;
  const f = fixture(async (_channel, endpoint) => endpoint === 'fishfm/library'
    ? hang ? new Promise(() => {}) : { ok: true, value: { library: { total: 2, tracks: [] } } }
    : { ok: true, value: { snapshot: snapshot(1), platforms: { netease: { installed: true } } } });
  try {
    await f.controller.refresh(); void f.controller.queryLibrary();
    t.mock.timers.tick(18001); await tick();
    assert.equal(f.controller.getSnapshot().libraryBusy, false);
    assert.match(f.controller.getSnapshot().libraryError, /rpc_timeout/);
    assert.equal(f.controller.getSnapshot().connected, true);
    hang = false; await f.controller.queryLibrary();
    assert.equal(f.controller.getSnapshot().library.total, 2);
  } finally { f.dispose(); t.mock.timers.reset(); }
});

test('first subscription requests minimal state and a failed initialization has retry instead of endless loading', async () => {
  let failed = true; const calls = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    return failed ? { ok: false, error: { code: 'dependency_missing', message: '运行依赖缺失，请重新安装正式包。' } }
      : { ok: true, value: { snapshot: snapshot(1), platforms: { netease: { installed: true } } } };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    assert.equal(calls[0].endpoint, 'fishfm/state'); assert.equal(calls[0].payload.minimal, true);
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    const nodes = all(f.render());
    assert.equal(nodes.some(n => n.children.includes('读取中')), false);
    assert.ok(nodes.some(n => n.children.includes('读取失败')));
    const retry = nodes.find(n => n.type === 'button' && n.children.includes('重新连接'));
    assert.ok(retry && !retry.props.disabled);
    failed = false; await retry.props.onClick();
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.ok(all(f.render()).some(n => n.type === 'button' && n.children.includes('扫码登录') && !n.props.disabled));
  } finally { off(); f.dispose(); }
});

for (const failedStage of ['platforms', 'library']) test(`installed client handles partial ${failedStage} initialization and recovery`, async () => {
  let failed = true;
  const api = createSettingsHandler({ async start() {}, async request(m) {
    if (failed && m.type === failedStage) throw Object.assign(new Error('read failed'), { code: 'read_failed' });
    return { snapshot: snapshot(1), platforms: { netease: { installed: true } }, library: { total: 0, tracks: [] } };
  } });
  const f = fixture((_channel, endpoint, payload, signal) => api(endpoint, payload, signal));
  try {
    await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.ok(f.controller.getSnapshot().snapshot);
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    const login = all(f.render()).find(n => n.type === 'button' && n.children.includes('扫码登录'));
    if (failedStage === 'library') { assert.ok(login && !login.props.disabled); assert.match(f.controller.getSnapshot().libraryError, /read_failed/); }
    else { assert.ok(!login || login.props.disabled); assert.match(f.controller.getSnapshot().platformError, /read_failed/); }
    failed = false; await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().platformError, ''); assert.equal(f.controller.getSnapshot().libraryError, '');
    assert.ok(all(f.render()).some(n => n.type === 'button' && n.children.includes('扫码登录') && !n.props.disabled));
  } finally { f.dispose(); }
});

test('an RPC that ignores abort still times out and releases refresh for retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let hang = true;
  const f = fixture(async () => hang ? new Promise(() => {}) : state(snapshot(1)));
  try {
    void f.controller.refresh();
    t.mock.timers.tick(18001); await tick();
    assert.equal(f.controller.getSnapshot().initializationState, 'error');
    assert.match(f.controller.getSnapshot().error, /rpc_timeout/);
    hang = false; await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().connected, true);
  } finally { f.dispose(); t.mock.timers.reset(); }
});

test('the client manifest only loads the UI packages the single-entry panel uses', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.dsh.client.inject, [
    '@deepseek-ai/dsh-client-connection',
    '@deepseek-ai/dsh-client-ui-layout',
    '@deepseek-ai/dsh-client-ui-sidebar',
  ]);
  assert.deepEqual(manifest.dsh.client.external, ['react']);
});

test('playback timings join accepted RPC and UI projections without leaking track data or misattributing natural playback', async () => {
  let revision = 1, instance = 'before', status = 'playing';
  const calls = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint === 'fishfm/command') { revision++; instance = 'selected'; status = 'resolving'; }
    return { ok: true, value: { snapshot: { ...snapshot(revision), commandVersion: revision, paused: false, status,
      current: { playInstanceId: instance, track: { title: 'PRIVATE TITLE', handle: 'PRIVATE HANDLE' } } },
      ...(endpoint === 'fishfm/command' ? { timing: { traceId: payload.traceId, coreReceivedAt: 100, coreAcceptedAt: 110 } } : {}) } };
  });
  try {
    await f.controller.refresh();
    await f.controller.command('next');
    const sent = calls.find(c => c.endpoint === 'fishfm/command').payload;
    assert.match(sent.traceId, /^[\w:.-]{1,100}$/);
    const received = f.controller.getPlaybackTrace().find(e => e.phase === 'rpc-received');
    assert.equal(received.traceId, sent.traceId);
    assert.equal(received.coreReceivedAt, 100);
    assert.equal(received.coreAcceptedAt, 110);
    status = 'playing'; await f.controller.refresh();
    const manual = f.controller.getPlaybackTrace().find(e => e.phase === 'ui-playing' && e.playInstanceId === 'selected');
    assert.equal(manual.traceId, sent.traceId);
    instance = 'natural'; revision++; await f.controller.refresh();
    const natural = f.controller.getPlaybackTrace().find(e => e.phase === 'ui-playing' && e.playInstanceId === 'natural');
    assert.equal(natural.traceId, null);
    const rows = f.controller.getPlaybackTrace();
    rows[0].phase = 'mutated';
    assert.notEqual(f.controller.getPlaybackTrace()[0].phase, 'mutated');
    assert.equal(JSON.stringify(rows).includes('PRIVATE'), false);
    assert.equal(calls.length, 4, 'timing must not add RPCs');
  } finally { f.dispose(); }
});

const managedFeedback=(revision,current=1,playInstanceId='feedback-song')=>({version:1,managementVersion:1,revision,current,playInstanceId,liked:current===1?1:0,reduced:current===-1?1:0});
const feedbackItem={key:'netease:feedback',track:{provider:'netease',providerTrackId:'feedback',title:'反馈歌曲',artist:'艺人'},score:1,updatedAt:1000};
const feedbackPage=(revision,options={})=>({version:1,revision,query:'',filter:'all',offset:0,limit:12,total:1,matched:1,counts:{liked:1,reduced:0},items:[feedbackItem],...options});
const managedState=(revision,feedback=managedFeedback(revision))=>({ok:true,value:{snapshot:{...snapshot(revision),paused:false,status:'playing',
  current:{playInstanceId:'feedback-song',track:feedbackItem.track}},insights:{feedback}}});

test('feedback management is capability-gated and collapsed; opening queries through its own endpoint',async()=>{
  let capable=false;const calls=[];
  const f=fixture(async(_c,endpoint,payload)=>{calls.push(endpoint);return endpoint==='fishfm/feedback-list'
    ?{ok:true,value:{feedbackPage:feedbackPage(1)}}:managedState(1,capable?managedFeedback(1):{version:1,liked:1,reduced:0});});
  try{
    await f.controller.refresh();assert.equal(all(f.render()).some(n=>n.children.includes('管理反馈')),false);
    capable=true;await f.controller.refresh();
    // Tabs mount on first visit: open the taste tab before looking for its manager.
    all(f.render()).find(n=>n.type==='nav').children.find(b=>b.children.includes('偏好与反馈')).props.onClick();
    const details=all(f.render()).find(n=>n.type==='details'&&n.props.className?.includes('fm-feedback-manager'));
    assert.ok(details);assert.equal(details.props.open,undefined);assert.equal(calls.includes('fishfm/feedback-list'),false);
    details.props.onToggle({currentTarget:{open:true}});await tick();
    assert.equal(f.controller.getSnapshot().feedbackPage.total,1);
    assert.ok(all(f.render()).some(n=>n.props['aria-label']==='撤销 反馈歌曲 的推荐反馈'));
  }finally{f.dispose();}
});

test('switching accounts resets feedback filters and ignores a late clear failure', async () => {
  let revision = 1, failClear;
  const queries = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/feedback-clear') return new Promise((_, reject) => { failClear = reject; });
    if (endpoint === 'fishfm/feedback-list') {
      queries.push({ ...payload });
      return { ok: true, value: { accountRevision: revision, feedbackPage: feedbackPage(1, payload) } };
    }
    if (endpoint === 'fishfm/profile') return { ok: true, value: {
      accountRevision: revision, insights: { feedback: managedFeedback(1) } } };
    const result = reviewState(revision, 0);
    result.value.snapshot.musicAccount = { provider: 'netease', revision };
    result.value.library.accountRevision = revision;
    return result;
  });
  try {
    await f.controller.refresh();
    f.controller.ensureProfile(); await tick();
    f.controller.setFeedbackOpen(true); await tick();
    await f.controller.queryFeedback('old', 'liked', 12);
    const clear = f.controller.clearFeedback(feedbackItem);
    revision++;
    await f.controller.refresh(); await tick();
    assert.equal(f.controller.getSnapshot().feedbackClearBusy, false);
    assert.equal(queries.length, 2, 'the new account starts with the manager closed');
    f.controller.setFeedbackOpen(true); await tick();
    assert.deepEqual(queries[2], { query: '', filter: 'all', offset: 0, limit: 12 });
    failClear(new Error('old account')); await clear;
    assert.equal(f.controller.getSnapshot().feedbackError, '');
  } finally { f.dispose(); }
});

test('feedback search generations reject older results and independent reads allow pause',async()=>{
  let finishOld;const f=fixture(async(_c,endpoint,payload)=>{
    if(endpoint==='fishfm/feedback-list')return payload.query==='old'?new Promise(resolve=>{finishOld=resolve;})
      :{ok:true,value:{feedbackPage:feedbackPage(1,{query:payload.query,filter:payload.filter,offset:payload.offset})}};
    return managedState(endpoint==='fishfm/command'?2:1,managedFeedback(1));
  });
  try{
    await f.controller.refresh();const old=f.controller.queryFeedback('old');
    assert.equal(f.controller.getSnapshot().busy,false);await f.controller.command('pause');
    await f.controller.queryFeedback('new','reduced',12);
    finishOld({ok:true,value:{feedbackPage:feedbackPage(1,{query:'old'})}});await old;
    assert.equal(f.controller.getSnapshot().feedbackPage.query,'new');assert.equal(f.controller.getSnapshot().feedbackListBusy,false);
  }finally{f.dispose();}
});

test('a delayed feedback clear and old poll cannot overwrite newer playback or acknowledged feedback',async()=>{
  let finishClear,finishPoll,reads=0;const calls=[];
  const f=fixture(async(_c,endpoint,payload)=>{
    calls.push({endpoint,payload});
    if(endpoint==='fishfm/feedback-list')return{ok:true,value:{feedbackPage:feedbackPage(1)}};
    if(endpoint==='fishfm/feedback-clear')return new Promise(resolve=>{finishClear=resolve;});
    if(endpoint==='fishfm/command')return{ok:true,value:{...managedState(3,managedFeedback(2,-1,'new-song')).value,
      snapshot:{...snapshot(3),paused:true,current:{playInstanceId:'new-song',track:{provider:'netease',providerTrackId:'new'}}}}};
    if(++reads>1)return new Promise(resolve=>{finishPoll=resolve;});
    return managedState(1);
  });
  try{
    await f.controller.refresh();await f.controller.queryFeedback();const poll=f.controller.refresh();
    const clearing=f.controller.clearFeedback(feedbackItem);assert.equal(f.controller.getSnapshot().busy,false);
    await f.controller.command('pause');assert.equal(f.controller.getSnapshot().snapshot.paused,true);
    finishClear({ok:true,value:{feedbackPage:feedbackPage(3,{items:[],matched:0,total:0}),feedback:managedFeedback(3,0),snapshot:managedState(0).value.snapshot}});await clearing;
    finishPoll(managedState(1));await poll;
    const current=f.controller.getSnapshot();assert.equal(current.snapshot.current.playInstanceId,'new-song');assert.equal(current.snapshot.paused,true);
    assert.equal(current.insights.feedback.revision,3);assert.equal(current.insights.feedback.current,-1);
    assert.equal(current.feedbackPage.total,0);
    assert.equal(calls.some(c=>c.endpoint.startsWith('fishfm/persona-')),false);
  }finally{f.dispose();}
});

test('feedback conflicts refresh the latest page without replaying the destructive action',async()=>{
  let pageRevision=1,writes=0;const f=fixture(async(_c,endpoint)=>{
    if(endpoint==='fishfm/feedback-list')return{ok:true,value:{feedbackPage:feedbackPage(pageRevision)}};
    if(endpoint==='fishfm/feedback-clear'){writes++;pageRevision=2;return{ok:false,error:{code:'feedback_conflict',message:'另一个窗口已更新'}};}
    return managedState(1);
  });
  try{
    await f.controller.refresh();await f.controller.queryFeedback();await f.controller.clearFeedback(feedbackItem);
    assert.equal(writes,1);assert.equal(f.controller.getSnapshot().feedbackPage.revision,2);
    assert.match(f.controller.getSnapshot().feedbackNotice,/核对最新/);assert.equal(f.controller.getSnapshot().connected,true);
  }finally{f.dispose();}
});

test('an uncertain feedback clear retries the same command id and accepts server page clamping',async()=>{
  const ids=[];let attempt=0;
  const f=fixture(async(_c,endpoint,payload)=>{
    if(endpoint==='fishfm/feedback-list')return{ok:true,value:{feedbackPage:feedbackPage(1,{offset:12,matched:13,total:13})}};
    if(endpoint==='fishfm/feedback-clear'){
      ids.push(payload.commandId);if(++attempt===1)throw new Error('网络中断');
      return{ok:true,value:{feedbackPage:feedbackPage(2,{offset:0}),feedback:managedFeedback(2,0)}};
    }
    return managedState(1);
  });
  try{
    await f.controller.refresh();await f.controller.queryFeedback('', 'all',12);
    await f.controller.clearFeedback(feedbackItem);assert.match(f.controller.getSnapshot().feedbackError,/网络中断/);
    await f.controller.clearFeedback(feedbackItem);assert.equal(ids[0],ids[1]);assert.equal(f.controller.getSnapshot().feedbackPage.offset,0);
  }finally{f.dispose();}
});

test('all snapshot entrances reject older revisions across platform, polling and command responses', async t => {
  const playing = revision => ({ ...snapshot(revision), paused: false, status: 'playing',
    current: { playInstanceId: 'new', track: { title: 'New track' } } });
  await t.test('platform update before late poll', async () => {
    let release, reads = 0, command;
    const f = fixture(async (_channel, endpoint, payload) => {
      if (endpoint === 'fishfm/command') { command = payload.type; return state({ ...playing(3), paused: true }); }
      if (endpoint === 'fishfm/playlists') return state(playing(2));
      if (++reads === 1) return state(snapshot(1));
      return new Promise(resolve => { release = resolve; });
    });
    try {
      await f.controller.refresh();
      const poll = f.controller.refresh();
      await f.controller.platformAction('playlists', 'netease');
      release(state(snapshot(1))); await poll;
      assert.equal(f.controller.getSnapshot().snapshot.revision, 2);
      assert.equal(f.controller.getSnapshot().snapshot.paused, false);
      await f.controller.playOrPause();
      assert.equal(command, 'pause', 'the button must use the newer playback state');
    } finally { f.dispose(); }
  });
  await t.test('cross-window polling update before late platform result', async () => {
    let release, reads = 0;
    const f = fixture(async (_channel, endpoint) => {
      if (endpoint === 'fishfm/playlists') return new Promise(resolve => { release = resolve; });
      return state(++reads === 1 ? snapshot(1) : playing(3));
    });
    try {
      await f.controller.refresh();
      const platform = f.controller.platformAction('playlists', 'netease');
      await f.controller.refresh();
      release(state(snapshot(2))); await platform;
      assert.equal(f.controller.getSnapshot().snapshot.revision, 3);
      assert.equal(f.controller.getSnapshot().snapshot.paused, false);
    } finally { f.dispose(); }
  });
  await t.test('late command snapshot', async () => {
    const f = fixture(async (_channel, endpoint) => state(endpoint === 'fishfm/command' ? snapshot(4) : playing(5)));
    try {
      await f.controller.refresh();
      await f.controller.command('setHumanPlayback', false);
      assert.equal(f.controller.getSnapshot().snapshot.revision, 5);
    } finally { f.dispose(); }
  });
});

test('reconnection accepts persisted Core restart pause and rejects a pre-restart platform snapshot', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-client-restart-'));
  const track = { provider: 'netease', providerTrackId: 'restart', title: 'Restart song', durationMs: 10000 };
  const provider = new FakeProvider(); provider.set(track, 'fake:restart');
  const make = () => createCoreHost({ dbPath: join(directory, 'state.sqlite'), playbackMode: 'fake', provider, output: { write() {} } });
  let host = make(), offline = false, release;
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/playlists') return new Promise(resolve => { release = resolve; });
    if (offline) throw Object.assign(new Error('Core unavailable'), { code: 'core_unavailable' });
    return state(host.snapshot());
  });
  try {
    await host.start();
    await host.handle({ type: 'command', command: { type: 'requestTrack', track } });
    await host.core.waitForIdle();
    const before = host.snapshot();
    assert.equal(before.paused, false);
    await f.controller.refresh();
    const pending = f.controller.platformAction('playlists', 'netease');
    offline = true; await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().connected, false);
    await host.close(); host = make(); await host.start();
    const restarted = host.snapshot();
    assert.equal(restarted.revision, before.revision, 'normal startup preserves revision instead of resetting it');
    assert.ok(restarted.commandVersion > before.commandVersion);
    offline = false; await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.equal(f.controller.getSnapshot().snapshot.paused, true);
    release(state(before)); await pending;
    assert.equal(f.controller.getSnapshot().snapshot.paused, true, 'the equal-revision old process response must not undo restart pause');
  } finally { f.dispose(); await host.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('failed credential cleanup shows a logged-out account and an actionable retry, then confirms deletion', async () => {
  let pending = false;
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/logout') {
      if (!pending) {
        pending = true;
        return { ok: false, error: { code: 'credential_cleanup_failed', message: '账号已退出，但本机凭据清理失败，请重试清理。', details: { cleanupPending: true, sessionDisabled: true } } };
      }
      pending = false;
    }
    return { ok: true, value: { snapshot: snapshot(1), login: null,
      platforms: { netease: { installed: true, account: { status: pending ? 'login_required' : 'authorized', cleanupPending: pending } } } } };
  });
  try {
    await f.controller.refresh();
    await f.controller.platformAction('logout', 'netease');
    all(f.render()).find(node => node.type === 'nav').children.find(button => button.children.includes('电台设置')).props.onClick();
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.equal(f.controller.getSnapshot().login, null);
    assert.match(f.controller.getSnapshot().notice, /清理失败/);
    assert.ok(!f.controller.getSnapshot().notice.includes('已删除'));
    const retry = all(f.render()).find(node => node.type === 'button' && node.children.includes('重试清理凭据'));
    assert.ok(retry);
    assert.equal(retry.props.disabled, false);
    await retry.props.onClick();
    assert.match(f.controller.getSnapshot().notice, /本机凭据已删除/);
    assert.equal(f.controller.getSnapshot().error, '');
  } finally { f.dispose(); }
});
function all(tree) { return !tree || typeof tree !== 'object' ? [] : [tree, ...tree.children.flatMap(all)]; }

test('expression saves do not block pause and stale polling cannot roll back an acknowledged style',async()=>{
  const view=(style,revision)=>({version:1,style,revision,available:true,examples:{}});
  let releaseSave,releasePoll,saveCalls=0,holdPoll=false;
  const response=(expression,paused=false)=>({ok:true,value:{snapshot:{...snapshot(paused?2:1),paused},insights:{expression}}});
  const f=fixture(async(_channel,endpoint,payload)=>{
    if(endpoint==='fishfm/expression-style'){
      saveCalls++;if(saveCalls===1)return new Promise(resolve=>{releaseSave=resolve;});
      return {ok:true,value:{expression:view(payload.style,2),snapshot:{...snapshot(0),paused:false}}};
    }
    if(endpoint==='fishfm/command')return response(view('current',0),true);
    if(holdPoll)return new Promise(resolve=>{releasePoll=resolve;});
    return response(view('current',0));
  });
  try{
    await f.controller.refresh();const saving=f.controller.saveExpression('lively',0);
    assert.equal(f.controller.getSnapshot().expressionBusy,true);assert.equal(f.controller.getSnapshot().busy,false);
    await f.controller.command('pause');
    releaseSave({ok:true,value:{expression:view('lively',1)}});await saving;
    assert.equal(f.controller.getSnapshot().snapshot.paused,true);assert.equal(f.controller.getSnapshot().expression.style,'lively');
    holdPoll=true;const poll=f.controller.refresh();await f.controller.saveExpression('concise',1);
    releasePoll(response(view('current',0),true));await poll;
    assert.equal(f.controller.getSnapshot().expression.style,'concise');assert.equal(f.controller.getSnapshot().expression.revision,2);
    assert.equal(f.controller.getSnapshot().snapshot.paused,true);
  }finally{f.dispose();}
});

test('expression drafts survive polling and conflicts until the user adopts saved settings',async()=>{
  let remote={version:1,style:'current',revision:0,available:true,examples:{current:'current',concise:'concise',lively:'lively'}};
  const f=fixture(async(_channel,endpoint)=>{
    if(endpoint==='fishfm/expression-style'){
      remote={...remote,style:'lively',revision:1};return {ok:false,error:{code:'expression_conflict',message:'另一窗口已更改表达设置'}};
    }
    return {ok:true,value:{snapshot:snapshot(1),insights:{expression:remote}}};
  });
  const select=()=>all(f.render()).find(n=>n.props['aria-label']==='表达风格');
  const button=label=>all(f.render()).find(n=>n.type==='button'&&n.children.includes(label));
  try{
    await f.controller.refresh();
    all(f.render()).find(n=>n.type==='nav').children.find(b=>b.children.includes('电台设置')).props.onClick();
    select().props.onChange({target:{value:'concise'}});
    await f.controller.refresh();assert.equal(select().props.value,'concise');
    await button('保存表达方式').props.onClick();
    assert.equal(select().props.value,'concise');assert.equal(button('保存表达方式').props.disabled,true);
    assert.equal(f.controller.getSnapshot().expression.style,'lively');
    await button('读取已保存设置').props.onClick();assert.equal(select().props.value,'lively');
    assert.equal(f.controller.getSnapshot().expressionError,'');
  }finally{f.dispose();}
});

test('discovery page is expanded and read-only, separates listening states and hides stale data when disconnected', async () => {
  let available = true, calls = 0;
  const endpoints = [];
  const journal = {status: 'ready', items: [
    {key: 'netease:1', title: 'Only recommended', artist: 'A', evidence: [{kind: 'platform-source', value: 'netease_similar'}]},
    {key: 'netease:2', title: 'Silent experience', artist: 'B', agentExperienced: true, silentExperienced: true, audibleHeard: false, evidence: []},
    {key: 'netease:3', title: 'Heard', artist: 'C', audibleHeard: true, userRequested: true, evidence: []},
  ]};
  const persona = {generatedAt: 1, discoveryJournal: journal, policy: {dailyTokens: 4000, maxOutputTokens: 256},
    ledger: {today: {knownTokens: 0}, total: {knownTokens: 0}, remainingTokens: 4000, recent: []}};
  const f = fixture(async (_channel, endpoint) => { calls++; endpoints.push(endpoint); return available ? {ok: true, value: {snapshot: snapshot(1), persona}} : {ok: false, error: {code: 'core_unavailable'}}; });
  try {
    await f.controller.refresh();
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('发现记录')).props.onClick();
    const card = all(f.render()).find(n => n.type === 'details' && n.props.className?.includes('fm-discoveries-card'));
    assert.ok(card); assert.equal(card.props.open, true);
    const words = all(card).flatMap(n => n.children.filter(c => typeof c === 'string')).join(' ');
    assert.match(words, /已推荐/); assert.match(words, /静音有效经历/); assert.match(words, /有效听过/); assert.match(words, /本机点播/);
    assert.equal(all(card).some(n => n.type === 'button'), false);
    assert.equal(endpoints.filter(name => name === 'fishfm/command' || name.startsWith('fishfm/persona-')).length, 0,
      'rendering the journal cannot issue commands or model requests');
    assert.equal(calls, 2, 'one light state read plus one on-demand profile read');
    available = false; await f.controller.refresh();
    const disconnected = all(f.render()).find(n => n.props.className?.includes('fm-discoveries-card'));
    const text = all(disconnected).flatMap(n => n.children.filter(c => typeof c === 'string')).join(' ');
    assert.match(text, /暂时无法读取/); assert.equal(text.includes('Only recommended'), false);
  } finally { f.dispose(); }
});

test('a late platform projection cannot resurrect discoveries cleared by a newer state snapshot', async () => {
  let release, reads = 0;
  const oldJournal = {status: 'ready', items: [{key: 'netease:1', title: 'Old account'}]};
  const make = (revision, journal) => ({ok: true, value: {snapshot: snapshot(revision), platforms: {}, persona: {generatedAt: 1, discoveryJournal: journal}}});
  const f = fixture(async (_channel, endpoint) => endpoint === 'fishfm/playlists' ? new Promise(resolve => { release = resolve; })
    : ++reads === 1 ? make(1, oldJournal) : make(2, {status: 'empty', items: []}));
  try {
    await f.controller.refresh();
    const pending = f.controller.platformAction('playlists', 'netease');
    await f.controller.refresh();
    release(make(1, oldJournal)); await pending;
    assert.equal(f.controller.getSnapshot().snapshot.revision, 2);
    assert.deepEqual(JSON.parse(JSON.stringify(f.controller.getSnapshot().persona.discoveryJournal.items)), []);
  } finally { f.dispose(); }
});

test('public playback artwork uses owned state PNGs while playing and paused', async () => {
  let current = { ...snapshot(1), status: 'playing', paused: false,
    current: { playInstanceId: 'public-art', track: { title: 'Song' } } };
  const f = fixture(async () => state(current));
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    const playing = all(f.render()).filter(node => node.type === 'img');
    assert.ok(playing.some(node => node.props.src === '/fishfm/assets/whale-listening.png'));
    assert.ok(playing.every(node => !node.props.src?.includes('whale-pot')));
    current = { ...current, revision: 2, paused: true, status: 'paused' };
    await f.controller.refresh();
    assert.ok(all(f.render()).some(node => node.type === 'img' && node.props.src === '/fishfm/assets/whale-idle.png'));
  } finally { off(); f.dispose(); }
});

test('playback effects are opt-in, persist locally, stop with playback and never call Core', async () => {
  let current = { ...snapshot(1), status: 'playing', paused: false };
  const calls = [], storage = new Map();
  const answer = () => ({ ok: true, value: { snapshot: current, features: { artwork: { gif: true, dolls: ['glm', 'deepseek'] } } } });
  const f = fixture(async (...args) => { calls.push(args); return answer(); }, storage);
  const off = f.controller.subscribe(() => {});
  const images = tree => all(tree).filter(node => node.type === 'img');
  try {
    await tick();
    assert.ok(images(f.render()).some(node => node.props.src.endsWith('whale-listening.png')));
    const count = calls.length;
    const easterSwitch = () => all(f.render()).find(node => node.props['aria-label'] === '小开关');
    easterSwitch().props.onClick();
    assert.equal(calls.length, count, 'a visual preference never calls the music service');
    assert.equal(storage.get('fishfm.playback.effects.v1'), 'true');
    assert.ok(images(f.render()).some(node => node.props.src.endsWith('.gif')));
    assert.ok(all(f.render()).some(node => node.type === 'canvas'));
    easterSwitch().props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} });
    assert.equal(easterSwitch().props['aria-checked'], false);
    assert.ok(images(f.render()).some(node => node.props.src.endsWith('whale-listening.png')));
    easterSwitch().props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
    assert.equal(easterSwitch().props['aria-checked'], true);
    assert.equal(calls.length, count);
    f.controller.setMotion('reduced');
    assert.ok(images(f.render()).some(node => node.props.src.endsWith('whale-pot-still.png')));
    assert.equal(all(f.render()).some(node => node.type === 'canvas'), false);
    f.controller.setMotion('full');
    current = { ...current, paused: true, status: 'paused', revision: 2 };
    await f.controller.refresh();
    assert.ok(images(f.render()).some(node => node.props.src.endsWith('whale-idle.png')));
    assert.equal(all(f.render()).some(node => node.type === 'canvas'), false);
    const remount = fixture(async () => answer(), storage);
    assert.equal(remount.controller.getSnapshot().playbackEffects, true);
    remount.dispose();
    current = { ...current, paused: false, status: 'playing', revision: 3 };
    await f.controller.refresh();
    f.controller.setPlaybackEffects(false);
    assert.ok(images(f.render()).some(node => node.props.src.endsWith('whale-listening.png')));
    assert.equal(all(f.render()).some(node => node.type === 'canvas'), false);
  } finally { off(); f.dispose(); }
});

test('a saved effects preference cannot request absent artwork in the public package', async () => {
  const f = fixture(async () => state({ ...snapshot(1), status: 'playing', paused: false }), new Map([['fishfm.playback.effects.v1', 'true']]));
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    const tree = all(f.render());
    assert.ok(tree.filter(node => node.type === 'img').every(node => !node.props.src.includes('whale-pot')));
    assert.equal(tree.find(node => node.props['aria-label'] === '小开关').props.disabled, true);
    assert.equal(tree.some(node => node.type === 'canvas'), false);
  } finally { off(); f.dispose(); }
});

test('the easter switch follows localStorage changes in another renderer without sending Core commands', async () => {
  const storage = new Map(), calls = [];
  const answer = async (...args) => { calls.push(args); return { ok: true, value: {
    snapshot: { ...snapshot(1), paused: false, status: 'playing' }, features: { artwork: { gif: true, dolls: ['glm'] } },
  } }; };
  const a = fixture(answer, storage), b = fixture(answer, storage);
  const offA = a.controller.subscribe(() => {}), offB = b.controller.subscribe(() => {});
  const hasGif = f => all(f.render()).some(node => node.type === 'img' && node.props.src.endsWith('.gif'));
  try {
    await tick();
    const count = calls.length;
    a.controller.setPlaybackEffects(true);
    b.dispatchStorage('fishfm.playback.effects.v1');
    assert.equal(b.controller.getSnapshot().playbackEffects, true);
    assert.ok(hasGif(b));
    a.controller.setPlaybackEffects(false);
    b.dispatchStorage('fishfm.playback.effects.v1', {});
    assert.equal(b.controller.getSnapshot().playbackEffects, true, 'sessionStorage must not change this preference');
    b.dispatchStorage('fishfm.playback.effects.v1');
    assert.equal(b.controller.getSnapshot().playbackEffects, false);
    assert.equal(hasGif(b), false);
    a.controller.setPlaybackEffects(true);
    b.dispatchStorage('unrelated-key');
    assert.equal(b.controller.getSnapshot().playbackEffects, false);
    b.dispatchStorage('fishfm.playback.effects.v1');
    storage.clear(); b.dispatchStorage(null);
    assert.equal(b.controller.getSnapshot().playbackEffects, false);
    assert.equal(calls.length, count, 'cross-window visual changes do not call Core');
  } finally { offA(); offB(); a.dispose(); b.dispose(); }
  assert.equal(b.windowListeners.get('storage')?.size, 0);
});

test('an empty LLM playlist offers real verification instead of reconnecting and refreshes the playlist projection',async()=>{
 const calls=[],playlist={songs:[{title:'Song',artist:'Artist'}],verified:[],attempts:[]};
 const f=fixture(async(_channel,endpoint,payload)=>{
  calls.push({endpoint,payload});
  if(endpoint==='fishfm/command')return{ok:false,error:{code:'no_candidates',message:'模型歌单尚无通过核对的歌曲'}};
  if(endpoint==='fishfm/discovery-refresh')return{ok:true,value:{snapshot:snapshot(1),insights:{recommendationMode:'llm'},persona:{generatedAt:2,recommendations:{...playlist,verified:[{index:0,track:{title:'Song',artist:'Artist'}}]}},discovery:{refreshing:false},platforms:{}}};
  return{ok:true,value:{snapshot:snapshot(1),insights:{recommendationMode:'llm'},persona:null,platforms:{}}};
 });
 const off=f.controller.subscribe(()=>{});try{
  await tick();await f.controller.command('next');assert.equal(f.controller.getSnapshot().connected,true);
  const nodes=all(f.render());assert.equal(nodes.some(n=>n.children.includes('重新连接')),false);
  await nodes.find(n=>n.children.includes('重新核对歌单')).props.onClick();
  assert.equal(calls.at(-1).endpoint,'fishfm/discovery-refresh');assert.equal(calls.at(-1).payload.provider,'netease');
  assert.equal(f.controller.getSnapshot().persona.recommendations.verified.length,1);assert.equal(f.controller.getSnapshot().errorCode,null);
 }finally{off();f.dispose();}
});

test('song feedback follows the captured playback instance and reset requires an explicit in-panel confirmation',async()=>{
 const current={playInstanceId:'client-play',track:{provider:'netease',providerTrackId:'1',title:'Song'}};
 let feedback={version:1,current:0,liked:0,reduced:0,canUndoReset:false};const calls=[];
 const f=fixture(async(_channel,endpoint,payload)=>{
  if(endpoint==='fishfm/command') {
   calls.push(payload);
   if(payload.type==='setTrackFeedback')feedback={...feedback,current:payload.value,liked:payload.value===1?1:0,reduced:payload.value===-1?1:0};
   if(payload.type==='resetTaste')feedback={...feedback,canUndoReset:true};
  }
  return {ok:true,value:{snapshot:{...snapshot(1),current},insights:{feedback},platforms:{}}};
 });
 const off=f.controller.subscribe(()=>{});try {
  await tick();let nodes=all(f.render());await nodes.find(n=>n.children.includes('喜欢')).props.onClick();
  assert.equal(calls[0].type,'setTrackFeedback');assert.equal(calls[0].playInstanceId,'client-play');assert.equal(calls[0].track.providerTrackId,'1');
  nodes=all(f.render());assert.equal(nodes.find(n=>n.children.includes('喜欢')).props['aria-pressed'],true);
  await nodes.find(n=>n.children.includes('喜欢')).props.onClick();assert.equal(calls.at(-1).value,0);
  nodes=all(f.render());nodes.find(n=>n.type==='nav').children.find(b=>b.children.includes('偏好与反馈')).props.onClick();
  nodes=all(f.render());nodes.find(n=>n.children.includes('仅重置成长偏好')).props.onClick();
  assert.equal(calls.some(c=>c.type==='resetTaste'),false,'opening confirmation never changes preferences');
  nodes=all(f.render());await nodes.find(n=>n.children.includes('确认重置')).props.onClick();
  assert.equal(calls.at(-1).type,'resetTaste');assert.equal(calls.at(-1).value.clearFeedback,false);
  assert.equal(f.controller.getSnapshot().snapshot.paused,true);assert.equal(f.controller.getSnapshot().insights.feedback.canUndoReset,true);
 }finally{off();f.dispose();}
});

test('a saved low output cap can be raised again within the allowed range',async()=>{
 let cap=64;const sent=[];
 const view=()=>({generatedAt:1,facts:{artists:[],validListens:0,exploration:70,discoveryEnabled:true},summary:null,
  policy:{dailyTokens:4000,maxOutputTokens:cap,minOutputTokens:64,outputMaximumTokens:4096,automatic:false,autoMinNewListens:50},
  ledger:{today:{knownTokens:0},total:{knownTokens:0,attempts:0,unknownCalls:0},localDecisionRequests:0,remainingTokens:4000,recent:[]}});
 const f=fixture(async(_channel,endpoint,payload)=>{
  if(endpoint==='fishfm/persona-output'){sent.push(payload);cap=payload.value;}
  return{ok:true,value:{snapshot:snapshot(1),persona:view(),platforms:{}}};
 });const off=f.controller.subscribe(()=>{});
 try{await tick();let nodes=all(f.render());nodes.find(n=>n.type==='nav').children.find(b=>b.children.includes('电台设置')).props.onClick();
  nodes=all(f.render());const input=nodes.find(n=>n.props['aria-label']==='单次输出 token 上限');
  assert.equal(input.props.max,4096);input.props.onChange({target:{value:'2048'}});
  nodes=all(f.render());const save=nodes.find(n=>n.children.includes('保存上限'));assert.equal(save.props.disabled,false);
  await save.props.onClick();assert.equal(sent[0].value,2048);assert.equal(f.controller.getSnapshot().persona.policy.maxOutputTokens,2048);
 }finally{off();f.dispose();}
});

test('clearing imported songs requires its own confirmation and updates the input library counter immediately',async()=>{
 let total=472;const calls=[];
 const f=fixture(async(_c,endpoint,payload)=>{
  if(endpoint==='fishfm/command'){calls.push(payload);if(payload.type==='resetLibrary')total=0;}
  return{ok:true,value:{snapshot:snapshot(1),library:{total,tracks:[]},insights:{libraryResetSupported:true,feedback:{version:1,current:0,liked:0,reduced:0,canUndoReset:total===0}},platforms:{}}};
 });const off=f.controller.subscribe(()=>{});try{
  await tick();let nodes=all(f.render());
  // Tabs mount on first visit: open the taste tab for the reset controls.
  nodes.find(n=>n.type==='nav').children.find(b=>b.children.includes('偏好与反馈')).props.onClick();
  nodes=all(f.render());nodes.find(n=>n.children.includes('清空输入曲库并重建偏好')).props.onClick();
  assert.equal(calls.length,0);nodes=all(f.render());assert.ok(nodes.some(n=>n.children.includes('清空 472 首输入歌曲并重建偏好？')));
  await nodes.find(n=>n.children.includes('确认清空输入曲库')).props.onClick();assert.equal(calls.at(-1).type,'resetLibrary');assert.equal(f.controller.getSnapshot().library.total,0);
  nodes=all(f.render());nodes.find(n=>n.type==='nav').children.find(b=>b.children.includes('电台设置')).props.onClick();
  assert.ok(all(f.render()).some(n=>n.children.includes('输入曲库 · 0 首（展开查看）')));
 }finally{off();f.dispose();}
});

test('motion preferences survive remount and never send Core commands', async () => {
  const storage = new Map(), calls = [];
  const f = fixture(async (_channel, endpoint) => { calls.push(endpoint); return state(snapshot(1)); }, storage);
  const off = f.controller.subscribe(() => {});
  await tick();
  all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
  all(f.render()).find(n => n.props['aria-label'] === '动态效果').props.onChange({ target: { value: 'off' } });
  assert.equal(f.render().props['data-motion'], 'off');
  assert.equal(calls.includes('fishfm/command'), false);
  off(); f.dispose();
  const again = fixture(async () => state(snapshot(1)), storage);
  try { assert.equal(again.render().props['data-motion'], 'off'); }
  finally { again.dispose(); }
});

test('manual first-play preserves autonomy settings and business errors do not mark the connection offline', async () => {
  const calls = [];
  const track = { provider: 'netease', providerTrackId: '42', title: 'Song' };
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint === 'fishfm/command') return { ok: false, error: { code: 'no_candidates', message: 'No candidates' } };
    const value = snapshot(1); value.settings.listening = false;
    return { ok: true, value: { snapshot: value, library: { total: 1, tracks: [track] } } };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick(); await f.controller.playOrPause();
    assert.equal(calls.at(-1).payload.type, 'requestTrack');
    assert.equal(f.controller.getSnapshot().snapshot.settings.listening, false);
    assert.equal(f.controller.getSnapshot().connected, true);
  } finally { off(); f.dispose(); }
});

test('an imported library restored from Core enables first playback and point play without importing again', async () => {
  const calls = [];
  const track = { provider: 'netease', providerTrackId: '42', title: 'Saved song', artist: 'Artist', durationMs: 180000 };
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    return { ok: true, value: { snapshot: snapshot(1), platforms: {}, library: { total: 1, tracks: [track] } } };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    const start = all(f.render()).find(n => n.children.includes('开始听歌'));
    assert.equal(start.props.disabled, false);
    await start.props.onClick();
    assert.equal(calls.at(-1).payload.type, 'resume');
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    await all(f.render()).find(n => n.props['aria-label'] === '播放 Saved song · Artist').props.onClick();
    await tick();
    const { traceId, ...request } = JSON.parse(JSON.stringify(calls.at(-1).payload));
    assert.match(traceId, /^[\w:.-]{1,100}$/);
    assert.deepEqual(request, { type: 'requestTrack', track });
  } finally { off(); f.dispose(); }
});

test('the floating player selects the active panel from the host hook and returns after leaving FeiyuFM', () => {
  const f = fixture(async () => state(snapshot(1)));
  try {
    assert.ok(f.renderOverlay(), 'the conversation shows the widget');
    assert.equal(f.renderOverlay({ activePanelId: 'fishfm' }), null, 'the full panel hides the widget');
    assert.ok(f.renderOverlay({ activePanelId: 'plugins' }), 'leaving the panel restores the widget');
  } finally { f.dispose(); }
});

test('the ASCII spectrum backdrop ships enabled, stays non-interactive and hides inside the FeiyuFM panel', () => {
  const f = fixture(async () => state(snapshot(1)));
  try {
    const strip = f.renderSpectrum();
    assert.ok(strip, 'the conversation area shows the spectrum background by default');
    assert.equal(strip.props.className, 'fm-spectrum-bg');
    assert.equal(strip.props['aria-hidden'], 'true', 'the backdrop stays out of the accessibility tree');
    assert.equal(strip.props.role, undefined, 'the backdrop is not a control');
    assert.equal(strip.props.style.pointerEvents, 'none', 'the backdrop never intercepts input');
    assert.equal(strip.props.style.display, 'none', 'without a measured conversation container it stays hidden');
    assert.equal(strip.props['data-active'], false, 'an idle snapshot shows the standby baseline');
    assert.equal(f.renderSpectrum({ activePanelId: 'fishfm' }), null, 'the full panel hides the band');
    assert.ok(f.renderSpectrum({ activePanelId: 'plugins' }), 'the band returns outside the panel');

    f.controller.setSpectrumVisible(false);
    assert.equal(f.renderSpectrum(), null, 'the interface toggle hides the band');
    assert.equal(f.storage.get('fishfm.spectrum.visible.v1'), 'false');
    f.controller.setSpectrumVisible(true);
    assert.ok(f.renderSpectrum(), 'the band returns when re-enabled');
  } finally { f.dispose(); }
});

test('a fresh fixture restores the saved spectrum visibility preference', () => {
  const storage = new Map([['fishfm.spectrum.visible.v1', 'false'], ['fishfm.spectrum.inset.v1', '{"left":77}']]);
  const f = fixture(async () => state(snapshot(1)), storage);
  try {
    assert.equal(f.controller.getSnapshot().spectrumVisible, false);
    assert.equal(f.controller.getSnapshot().spectrumInset, undefined, 'the backdrop is positioned by measurement, not a stored inset');
    assert.equal(f.renderSpectrum(), null);
  } finally { f.dispose(); }
});

test('the panel exposes a spectrum switch that flips the stored preference', async () => {
  const f = fixture(async () => state(snapshot(1)));
  const off = f.controller.subscribe(() => {});
  try {
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    const toggle = all(f.render()).find(n => n.props['aria-label'] === '背景频谱');
    assert.ok(toggle, 'the interface settings list the spectrum background');
    assert.equal(toggle.props['aria-checked'], true);
    toggle.props.onClick();
    assert.equal(f.storage.get('fishfm.spectrum.visible.v1'), 'false');
    assert.equal(all(f.render()).find(n => n.props['aria-label'] === '背景频谱').props['aria-checked'], false);
  } finally { off(); f.dispose(); }
});

test('companion settings page retains drafts, shares models and keeps playback available across all four pages', async () => {
  const older={provider:'netease',providerTrackId:'older',title:'Old approved',artist:'Artist'};
  const latest={...older,providerTrackId:'latest',title:'Newest batch'};
  let requested, revision=1, paused=false, discoveryRate=.2;
  const commands=[];
  const f=fixture(async(_channel,endpoint,payload)=>{
    if(endpoint==='fishfm/persona-recommendations')requested=payload;
    if(endpoint==='fishfm/command'){
      commands.push(payload);revision++;
      if(payload.type==='pause')paused=true;
      if(payload.type==='next')paused=false;
      if(payload.type==='setDiscoveryRate')discoveryRate=payload.value;
    }
    return{ok:true,value:{snapshot:{...snapshot(revision),settings:{...snapshot(revision).settings,discoveryRate},paused,status:paused?'paused':'playing',
      current:{playInstanceId:'current',track:{...older,providerTrackId:'current'}}},
      library:{total:1,tracks:[]},features:{personaSummary:true,importSources:true},
      platforms:{netease:{installed:true,account:{status:'authorized'}}},playlists:[{id:'first',title:'First'},{id:'second',title:'Second'}],
      summaryModels:[{provider:'p',model:'a',label:'A'},{provider:'p',model:'b',label:'B'}],
      persona:{generatedAt:1,policy:{dailyTokens:100000,maxOutputTokens:256},ledger:{today:{knownTokens:0},total:{knownTokens:0,attempts:0},remainingTokens:100000},
        recommendationRoute:{provider:'p',model:'a'},recommendationPipeline:{pipeline:'platform-filter',referenceCount:1,tracks:[latest],playbackPool:{total:2,available:1,recentBlocked:1,tracks:[older]}}}}};
  });
  try{
    await f.controller.refresh();let nodes=all(f.render());
    assert.equal(nodes.filter(n=>n.type==='button'&&n.children.includes('电台设置')).length,1);
    const nav=nodes.find(n=>n.type==='nav');
    assert.deepEqual(nav.children.map(n=>n.children[0]),['正在听','发现记录','偏好与反馈','电台设置']);
    const pageButtons=nav.children;
    const activePage=()=>all(f.render()).filter(n=>pageButtons.some(b=>b.props['aria-controls']===n.props.id)&&!n.props.hidden);
    assert.equal(activePage()[0].props.id,pageButtons[0].props['aria-controls']);
    assert.equal(nodes.some(n=>n.type==='dialog'),false);
    assert.equal(all(nodes.find(n=>n.type==='header')).filter(n=>n.type==='button').length,1);
    assert.ok(nodes.some(n=>n.props['aria-label']==='播放 Old approved · Artist'));
    assert.equal(nodes.some(n=>n.props['aria-label']==='播放 Newest batch · Artist'),false);
    pageButtons[3].props.onClick();
    let settingsPage=activePage()[0];assert.equal(settingsPage.props.className,'fm-settings-page');
    all(settingsPage).find(n=>n.props['aria-label']==='新歌探索率').props.onChange({target:{value:'73'}});
    all(settingsPage).find(n=>n.props['aria-label']==='导入来源').props.onChange({target:{value:'playlist'}});
    await tick();
    all(f.render()).find(n=>n.props['aria-label']==='输入歌单').props.onChange({target:{value:'second'}});
    all(settingsPage).find(n=>n.props['aria-label']==='推荐模型').props.onChange({target:{value:JSON.stringify(['p','b'])}});
    for(const button of pageButtons){
      button.props.onClick();
      assert.equal(activePage().length,1);
      assert.equal(activePage()[0].props.id,button.props['aria-controls']);
      nodes=all(f.render());
      assert.equal(nodes.find(n=>n.type==='button'&&n.props['aria-controls']===button.props['aria-controls']).props['aria-pressed'],true);
      assert.equal(nodes.filter(n=>n.props['aria-label']==='播放控制').length,1);
    }
    settingsPage=activePage()[0];
    assert.equal(all(settingsPage).find(n=>n.props['aria-label']==='新歌探索率').props.value,73);
    assert.equal(all(settingsPage).find(n=>n.props['aria-label']==='导入来源').props.value,'playlist');
    assert.equal(all(settingsPage).find(n=>n.props['aria-label']==='输入歌单').props.value,'second');
    assert.equal(requested,undefined,'page changes and model selection do not request recommendations');
    assert.equal(all(settingsPage).find(n=>n.props['aria-label']==='推荐模型').props.value,JSON.stringify(['p','b']),'the main settings tab retains the model choice');
    const strayClose=all(f.render({close(){}}));
    assert.ok(strayClose.some(n=>n.type==='nav'),'a stray close prop cannot switch the main panel into the removed settings seat');
    assert.equal(strayClose.some(n=>n.children.includes('关闭设置')),false,'the legacy settings close action is gone');
    await all(settingsPage).find(n=>n.type==='button'&&n.children.includes('保存')).props.onClick();
    assert.equal(commands.at(-1).type,'setDiscoveryRate');assert.equal(commands.at(-1).value,.73);
    let dock=all(f.render()).find(n=>n.props['aria-label']==='播放控制');
    await all(dock).find(n=>n.type==='button'&&n.children.includes('暂停')).props.onClick();
    assert.equal(commands.at(-1).type,'pause');assert.equal(f.controller.getSnapshot().snapshot.paused,true);
    dock=all(f.render()).find(n=>n.props['aria-label']==='播放控制');
    const next=all(dock).find(n=>n.type==='button'&&n.children.includes('下一首'));
    assert.equal(next.props.disabled,false);await next.props.onClick();assert.equal(commands.at(-1).type,'next');
    pageButtons[0].props.onClick();
    nodes=all(f.render());await nodes.find(n=>n.type==='button'&&n.children.includes('补充歌单')).props.onClick();
    assert.equal(requested.model,'b','the settings selection drives the visible pool action');
  }finally{f.dispose();}
});

test('a delayed platform reply cannot restore an older pool at an equal persona timestamp',async()=>{
  let release,current=1;
  const response=revision=>({ok:true,value:{snapshot:snapshot(revision),persona:{generatedAt:100,
    recommendationPipeline:{pipeline:'platform-filter',playbackPool:{tracks:[{providerTrackId:String(revision)}]}}}}});
  const f=fixture(async(_channel,endpoint)=>endpoint==='fishfm/playlists'?new Promise(resolve=>{release=resolve;}):response(current));
  try{
    await f.controller.refresh();const old=f.controller.platformAction('playlists','netease');
    current=3;await f.controller.refresh();release(response(2));await old;
    assert.equal(f.controller.getSnapshot().persona.recommendationPipeline.playbackPool.tracks[0].providerTrackId,'3');
  }finally{f.dispose();}
});

test('client contributes native sidebar and main seats; controls send Core commands', async () => {
  const calls = [];
  const f = fixture(async (channel, endpoint, payload) => { calls.push({ channel, endpoint, payload }); return state(snapshot(calls.length, endpoint !== 'fishfm/command')); });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    assert.deepEqual(f.registrations.map(r => r.options.name), ['main', 'sidebar.panellist', 'shell.overlay', 'shell.overlay']);
    assert.equal(f.registrations.some(r => r.options.name === 'settings.section'), false, 'the global settings seat is not registered');
    assert.equal(f.registrations.find(r => r.options.name === 'main').options.key, 'fishfm');
    assert.deepEqual(f.registrations.filter(r => r.options.name === 'shell.overlay').map(r => r.options.id), ['fishfm.player', 'fishfm.spectrum']);
    const nodes = all(f.render());
    // The settings tab mounts on first visit; the dock stays available regardless.
    nodes.find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    const toggle = all(f.render()).find(n => n.props['aria-label'] === '电脑输出声音');
    assert.equal(toggle.props['aria-checked'], true);
    assert.equal(toggle.props.disabled, false);
    await toggle.props.onClick();
    assert.equal(calls.at(-1).endpoint, 'fishfm/command');
    assert.equal(calls.at(-1).payload.type, 'setHumanPlayback');
    assert.equal(calls.at(-1).payload.value, false);
    assert.equal(all(f.render()).find(n => n.props['aria-label'] === '电脑输出声音').props['aria-checked'], false);
    const strayClose = all(f.render({ close: () => { throw new Error('the removed settings seat must not be rendered'); } }));
    assert.ok(strayClose.some(n => n.type === 'nav'), 'the main panel keeps its four-tab navigation');
    assert.equal(strayClose.some(n => n.children.includes('关闭设置')), false, 'no legacy settings close action');
    const input=all(f.render()).find(n=>n.type==='details'&&n.props.className==='fm-input-library');
    assert.ok(input,'settings retain the input library behind a disclosure');
    assert.notEqual(input.props.open,true,'input library starts collapsed');
    assert.equal(all(f.render()).find(n => n.children.includes('开始听歌')).props.disabled, true);
  } finally { off(); f.dispose(); }
  assert.equal(f.intervals.size, 0); assert.equal(f.styles.length, 0);
});

test('a stale read cannot overwrite a saved setting, and hidden panels stop polling', async () => {
  let reads = 0, stale;
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/command') return state(snapshot(2, false));
    if (++reads === 1) return state(snapshot(1));
    return new Promise(resolve => { stale = resolve; });
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    const pending = f.controller.refresh();
    await f.controller.command('setHumanPlayback', false);
    stale(state(snapshot(1, true))); await pending;
    assert.equal(f.controller.getSnapshot().snapshot.settings.humanPlayback, false);
    off(); assert.equal(f.intervals.size, 0);
  } finally { f.dispose(); }
});

test('a pending model summary does not block pause and its stale response cannot overwrite playback',async()=>{
 let complete;const calls=[];
 const f=fixture(async(_channel,endpoint,payload)=>{
  calls.push(endpoint);
  if(endpoint==='fishfm/persona-summary')return new Promise(resolve=>{complete=resolve;});
  if(endpoint==='fishfm/command')return state({...snapshot(2),paused:true});
  return state({...snapshot(1),paused:false});
 });
 const off=f.controller.subscribe(()=>{});
 try{await tick();const pending=f.controller.personaAction('summary',{provider:'configured',model:'model'});await tick();
  await f.controller.command('pause');assert.equal(calls.includes('fishfm/command'),true);assert.equal(f.controller.getSnapshot().snapshot.paused,true);
  complete({ok:true,value:{snapshot:{...snapshot(0),paused:false},persona:null}});await pending;
  assert.equal(f.controller.getSnapshot().snapshot.paused,true);assert.equal(f.controller.getSnapshot().summaryBusy,false);
 }finally{off();f.dispose();}
});

test('legacy cooldowns use plain feedback while current gates allow manual picking and failures retain point play',async()=>{
 let gate=null,error={code:'summary_cooldown',message:'刚刚运行过',details:{retryAt:901000,serverNow:62000}},now=62000;
 const track={provider:'netease',providerTrackId:'1',title:'Song',artist:'Artist'};
 const persona=()=>({generatedAt:now,policy:{dailyTokens:4000,maxOutputTokens:256},
  ledger:{today:{knownTokens:100},total:{knownTokens:100,attempts:1},remainingTokens:3900},
  recommendationRoute:{provider:'p',model:'m'},recommendationAvailability:gate,
  recommendationPipeline:{pipeline:'platform-filter',referenceCount:1,tracks:[track]}});
 let requests=0;
 const f=fixture(async(_channel,endpoint)=>{
  if(endpoint==='fishfm/persona-recommendations'){requests++;return{ok:false,error};}
  return{ok:true,value:{snapshot:{...snapshot(1),paused:true,current:{track}},persona:persona(),
   summaryModels:[{provider:'p',model:'m',label:'Model'}],features:{personaSummary:true},library:{total:1,tracks:[track]}}};
 });const off=f.controller.subscribe(()=>{});
 try{
  await tick();gate={reason:'summary_cooldown',retryAt:901000,serverNow:now};
  await f.controller.personaAction('recommendations',{provider:'p',model:'m'});
  assert.equal(f.controller.getSnapshot().summaryError,'');
  assert.ok(all(f.render()).some(node=>node.type==='button'&&node.children.includes('稍后再试')&&node.props.disabled));
  assert.ok(!all(f.render()).some(node=>node.children.some(child=>typeof child==='string'&&child.includes('后可换'))));
  assert.equal(all(f.render()).find(node=>node.props['aria-label']==='播放 Song · Artist').props.disabled,false);
  now=901000;gate={reason:null,serverNow:now};await f.controller.refresh();
  assert.ok(all(f.render()).some(node=>node.type==='button'&&node.children.includes('补充歌单')&&!node.props.disabled));
  assert.equal(requests,1,'expiry itself does not trigger a model call');
  error={code:'provider_failure',message:'服务暂不可用'};
  await f.controller.personaAction('recommendations',{provider:'p',model:'m'});
  assert.equal(f.controller.getSnapshot().summaryError,'服务暂不可用');
  const tree=all(f.render());assert.ok(tree.some(node=>node.type==='summary'&&node.children.includes('技术详情')));
  assert.ok(tree.some(node=>node.type==='code'&&node.children.includes('provider_failure')));
  assert.equal(tree.find(node=>node.props['aria-label']==='播放 Song · Artist').props.disabled,false);
  assert.equal(f.controller.getSnapshot().snapshot.paused,true);
 }finally{off();f.dispose();}
});
test('the automatic toggle and the output cap are separate actions with their own endpoints and notices', async () => {
  const calls = [];
  const persona = { generatedAt: 5, facts: { artists: [], validListens: 0, exploration: 70, discoveryEnabled: true },
    summary: null, summaryStale: true, policy: { automatic: false, automaticDue: false, automaticBlockedBy: 'disabled',
      dailyTokens: 4000, maxOutputTokens: 256, minOutputTokens: 64, autoMinNewListens: 50, maxPromptBytes: 1500, factsBytes: 400 },
    ledger: { today: { attempts: 0, knownTokens: 0, unknownCalls: 0, chargedTokens: 0 }, total: { attempts: 0, knownTokens: 0, unknownCalls: 0, chargedTokens: 0 },
      remainingTokens: 4000, localDecisionRequests: 0, recent: [] } };
  // The refresh returns a newer projection, every write returns the stale one.
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint.startsWith('fishfm/persona')) return { ok: true, value: { persona, summaryModels: [], summaryResult: null } };
    return { ok: true, value: { snapshot: snapshot(1), persona: { ...persona, generatedAt: 9 } } };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    assert.equal(f.controller.getSnapshot().persona.generatedAt, 9, 'the refresh publishes the newer projection');
    await f.controller.personaAction('automatic', { value: true });
    assert.deepEqual(calls.at(-1), { endpoint: 'fishfm/persona-automatic', payload: { value: true } });
    assert.equal(f.controller.getSnapshot().summaryNotice, '自动总结已开启，只在画像更新且预算允许时运行。');
    assert.equal(f.controller.getSnapshot().persona.generatedAt, 9, 'the stale write response cannot roll the profile back');
    await f.controller.personaAction('output', { value: 64 });
    assert.deepEqual(calls.at(-1), { endpoint: 'fishfm/persona-output', payload: { value: 64 } });
    assert.equal(f.controller.getSnapshot().summaryNotice, '单次输出上限已保存。');
    assert.equal(f.controller.getSnapshot().summaryBusy, false);
  } finally { off(); f.dispose(); }
});

test('failed writes are visible and block further changes until a successful refresh', async () => {
  const f = fixture(async (_channel, endpoint) => endpoint === 'fishfm/command'
    ? { ok: false, error: { code: 'core_unavailable', message: '服务离线' } } : state(snapshot(1)));
  const off = f.controller.subscribe(() => {});
  try {
    await tick(); await f.controller.command('pause');
    assert.equal(f.controller.getSnapshot().connected, false);
    assert.match(f.controller.getSnapshot().error, /core_unavailable/);
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    assert.equal(all(f.render()).find(n => n.props['aria-label'] === '电脑输出声音').props.disabled, true);
    await f.controller.refresh(); assert.equal(f.controller.getSnapshot().connected, true);
  } finally { off(); f.dispose(); }
});

test('record hover and expansion share transport, modes and a direct link to settings', async () => {
  const calls = [];
  let selected = null;
  const f = fixture(async (channel, endpoint, payload) => {
    calls.push({ channel, endpoint, payload });
    return state({ ...snapshot(calls.length), current: { track: { title: 'Rain', artist: 'Aster' }, positionMs: 40_000 } });
  });
  const overlayRegistration = f.registrations.find(r => r.options.name === 'shell.overlay');
  // The production slot injects the same controller and DSH layout action.
  overlayRegistration.options.inject = () => ({ controller: f.controller, layout: { selectPanel(id) { selected = id; } } });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    let nodes = all(f.renderOverlay());
    assert.ok(nodes.some(n => n.props['aria-label']?.includes('Rain')));
    const root = nodes.find(n => n.props.className === 'fm-float');
    assert.ok(!nodes.some(n => n.props.className === 'fm-float-actions'));
    root.props.onPointerEnter({ pointerType: 'mouse' });
    nodes = all(f.renderOverlay());
    assert.ok(nodes.some(n => n.props['aria-label'] === '播放下一首'));
    assert.ok(!nodes.some(n => n.props['aria-label'] === '音量'));
    nodes.find(n => n.props['aria-expanded'] === false && n.props['aria-controls'] === 'fishfm-quick-controls').props.onClick();
    nodes = all(f.renderOverlay());
    assert.ok(nodes.some(n => n.props.role === 'dialog' && n.props['aria-label'] === '音乐快捷控制'));
    const play = nodes.find(n => n.props['aria-label'] === '继续播放');
    assert.equal(play.props.disabled, false);
    await play.props.onClick();
    assert.equal(calls.at(-1).endpoint, 'fishfm/command');
    assert.equal(calls.at(-1).payload.type, 'resume');

    assert.ok(nodes.some(n => n.props['aria-label'] === '音量'));
    await nodes.find(n => n.type === 'button' && n.children.includes('专注')).props.onClick();
    assert.equal(calls.at(-1).payload.type, 'setMode');
    assert.equal(calls.at(-1).payload.value, 'focus');
    nodes.find(n => n.children.includes('电台设置')).props.onClick();
    assert.equal(f.controller.getSnapshot().settingsRequested, true);
    assert.equal(selected, 'fishfm');
  } finally { off(); f.dispose(); }
});

test('an expired import refreshes the account card and exposes the re-login state', async () => {
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/import') return { ok: false, error: { code: 'login_required', message: '登录已过期，请重新扫码。' } };
    return { ok: true, value: { snapshot: snapshot(2), platforms: { netease: { installed: true, account: { status: 'expired' } } } } };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    await f.controller.platformAction('import', 'netease');
    const current = f.controller.getSnapshot();
    assert.equal(current.platforms.netease.account.status, 'expired');
    assert.equal(current.login.status, 'expired');
    all(f.render()).find(node => node.type === 'nav').children.find(button => button.children.includes('电台设置')).props.onClick();
    const nodes = all(f.render());
    assert.ok(nodes.some(node => node.children.includes('登录已失效')));
    assert.equal(nodes.some(node => node.children.includes('二维码已过期')), false);
    assert.match(current.error, /登录已过期/);
    assert.equal(current.connected, true, 'a platform login failure does not masquerade as a Core disconnect');
  } finally { off(); f.dispose(); }
});

test('a failed login validation is retryable in the panel and is not labelled QR expiration', async () => {
  let checks = 0;
  const expired = () => ({ ok: true, value: { snapshot: snapshot(1), platforms: { netease: { installed: true, account: { status: 'expired' } } } } });
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/login-start') return { ...expired(), value: { ...expired().value, login: { provider: 'netease', status: 'waiting', qrImage: 'data:image/png;base64,test' } } };
    if (endpoint === 'fishfm/login-poll') {
      if (++checks === 1) return { ok: false, error: { code: 'provider_failure', message: '账号校验暂时失败', retryable: true, details: { stage: 'login_status' } } };
      return { ok: true, value: { snapshot: snapshot(2), platforms: { netease: { installed: true, account: { status: 'authorized' } } }, login: { provider: 'netease', status: 'authorized', accountId: '42' } } };
    }
    return expired();
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick(); await f.controller.platformAction('begin', 'netease'); await f.controller.platformAction('poll', 'netease');
    all(f.render()).find(node => node.type === 'nav').children.find(button => button.children.includes('电台设置')).props.onClick();
    let nodes = all(f.render());
    assert.ok(nodes.some(node => node.children.includes('登录校验未通过')));
    assert.equal(nodes.some(node => node.children.includes('二维码已过期')), false);
    await nodes.find(node => node.children.includes('重试登录校验')).props.onClick();
    assert.equal(f.controller.getSnapshot().login.status, 'authorized'); assert.equal(checks, 2);
  } finally { off(); f.dispose(); }
});

test('a QR detection failure retries the existing attempt without starting another QR', async () => {
  let begins = 0, polls = 0;
  const value = { snapshot: snapshot(1), platforms: { netease: { installed: true, account: { status: 'login_required' } } } };
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/login-start') { begins++; return { ok: true, value: { ...value, login: { provider: 'netease', status: 'waiting' } } }; }
    if (endpoint === 'fishfm/login-poll') {
      if (++polls === 1) return { ok: false, error: { code: 'provider_failure', message: '检测暂时失败', details: { stage: 'login_qr_check', platformCode: 502 } } };
      return { ok: true, value: { ...value, login: { provider: 'netease', status: 'authorized', accountId: '42' } } };
    }
    return { ok: true, value };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick(); await f.controller.platformAction('begin', 'netease'); await f.controller.platformAction('poll', 'netease');
    all(f.render()).find(node => node.type === 'nav').children.find(button => button.children.includes('电台设置')).props.onClick();
    const nodes = all(f.render());
    assert.equal(nodes.some(node => node.children.includes('二维码已过期')), false);
    await nodes.find(node => node.children.includes('重试扫码检测')).props.onClick();
    assert.equal(begins, 1); assert.equal(polls, 2);
    assert.equal(f.controller.getSnapshot().login.status, 'authorized');
  } finally { off(); f.dispose(); }
});

test('record visibility and free placement survive a renderer remount', () => {
  const storage = new Map();
  const first = fixture(async () => state(snapshot(1)), storage);
  first.controller.setWidgetVisible(false);
  first.controller.setWidgetPosition({ left: 374, top: 285 });
  assert.equal(first.controller.getSnapshot().widgetVisible, false);
  first.dispose();
  const second = fixture(async () => state(snapshot(1)), storage);
  try {
    assert.equal(second.controller.getSnapshot().widgetVisible, false);
    assert.equal(second.controller.getSnapshot().widgetPosition.left, 374);
    assert.equal(second.controller.getSnapshot().widgetPosition.top, 285);
    assert.equal(second.renderOverlay(), null, 'a hidden overlay stays hidden after remount');
  } finally { second.dispose(); }
});

test('record drag distinguishes taps, suppresses the release click and discards cancelled movement', () => {
  const effects = [];
  const f = fixture(async () => state(snapshot(1)), new Map(), effects);
  const target = { closest() { return null; }, setPointerCapture() {}, hasPointerCapture() { return true; } };
  const pointer = (type, x, y) => ({ type, pointerId: 1, pointerType: 'touch', button: 0,
    clientX: x, clientY: y, target, currentTarget: target });
  let release;
  try {
    const surface = f.renderOverlay();
    surface.props.ref.current = { getBoundingClientRect: () => ({ width: 960, height: 600 }) };
    release = effects[0]();
    const props = all(f.renderOverlay()).find(n => n.props.className === 'fm-float').props;
    const drag = (x, y, cancel = false) => {
      props.onPointerDown(pointer('pointerdown', 900, 540));
      props.onPointerMove(pointer('pointermove', x, y));
      if (cancel) props.onPointerCancel(pointer('pointercancel', x, y));
      else props.onPointerUp(pointer('pointerup', x, y));
    };
    drag(895, 538);
    assert.equal(f.controller.getSnapshot().widgetPosition, null);
    props.onClickCapture({ detail: 1, preventDefault: () => assert.fail('tap suppressed') });
    drag(120, 40, true);
    assert.equal(f.controller.getSnapshot().widgetPosition, null);
    drag(377, 325);
    assert.deepEqual({ ...f.controller.getSnapshot().widgetPosition }, { left: 357, top: 305 });
    let suppressed = false;
    props.onClickCapture({ detail: 1, preventDefault() {}, stopPropagation() { suppressed = true; } });
    assert.equal(suppressed, true);
    const disc = all(f.renderOverlay()).find(n => n.props.className === 'fm-record');
    disc.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
    assert.equal(f.controller.getSnapshot().widgetPosition.left, 369);
  } finally { release?.(); f.dispose(); }
});

test('main panel renders streamlined companion reply and single-track seed discovery while keeping floating drawer clean', async () => {
  assert.deepEqual(
    companionNote({ current: { track: { provider: 'netease', providerTrackId: '1', title: '絮雪' }, origin: { llmReason: '冷冽弦乐与清透人声' } } }, null),
    { text: '冷冽弦乐与清透人声', kind: 'reason', label: '选歌理由' },
  );
  assert.deepEqual(
    companionNote(
      { paused: false, current: { track: { provider: 'netease', providerTrackId: '1', title: '絮雪' }, origin: { llmReason: '冷冽弦乐与清透人声' } } },
      { reply: { variants: { concise: '平台候选经模型筛选，本地规则执行。' } } },
      'concise',
    ),
    { text: '平台候选经模型筛选，本地规则执行。', kind: 'reason', label: '选歌理由' },
  );
  assert.deepEqual(
    companionNote({ current: { track: { provider: 'netease', providerTrackId: '1', title: '絮雪' }, selectedBy: 'user', origin: null } }, null),
    { text: '你点播的歌', kind: 'source', label: '推荐来源' },
  );

  const discoveryPayloads = [];
  const current = {
    ...snapshot(1), paused: false, status: 'playing',
    current: {
      playInstanceId: 'pi-seed', positionMs: 12_000, selectedBy: 'agent',
      origin: { source: 'netease_similar', llmReason: '冷冽弦乐与清透人声，延续你最近常听的冬夜静谧感。' },
      track: { provider: 'netease', providerTrackId: '99', title: '絮雪', artist: 'COP / 洛天依', durationMs: 232_000 },
    },
  };
  const insights = {
    feedback: { version: 1, current: 0, liked: 0, reduced: 0 },
    explanation: { text: '来自相似推荐。' },
    reply: { text: '来自相似推荐。' },
  };
  const layoutEffects = [], passiveEffects = [], cleanups = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/discovery-refresh') {
      discoveryPayloads.push(payload);
      return { ok: true, value: { discovery: { state: 'refreshing', reason: null }, snapshot: current, insights, platforms: { netease: { installed: true, account: { status: 'authorized' } } } } };
    }
    return { ok: true, value: { snapshot: current, insights, platforms: { netease: { installed: true, account: { status: 'authorized' } } } } };
  }, new Map(), layoutEffects, passiveEffects);
  const flush = () => {
    for (const queue of [layoutEffects, passiveEffects]) {
      while (queue.length) {
        const cleanup = queue.shift()();
        if (typeof cleanup === 'function') cleanups.push(cleanup);
      }
    }
  };
  try {
    await f.controller.refresh();
    // Main panel displays streamlined reply card with source tag, zero-shift evidence popover, and seed discovery button.
    assert.match(css, /\.fm-reply-popover\s*\{[^}]*position:absolute/);
    assert.match(css, /\.fishfm\s+\.fm-now-layout\s+\.fm-companion-hero\s*\{[^}]*align-items:start/);
    let mainNodes = all(f.render());
    assert.ok(mainNodes.some(n => n.props.className === 'fm-reply-tag' && n.children.includes('相似推荐')));
    assert.ok(mainNodes.some(n => n.props.className === 'fm-reply-text' && String(n.children[0]).includes('冷冽弦乐与清透人声')));
    const evidenceBtn = mainNodes.find(n => n.props.className === 'fm-reply-evidence-trigger');
    assert.equal(evidenceBtn.props['aria-expanded'], false);
    assert.equal(mainNodes.find(n => n.props.className === 'fm-reply-popover'), undefined);
    evidenceBtn.props.onClick();
    mainNodes = all(f.render());
    assert.ok(mainNodes.find(n => n.props.className === 'fm-reply-popover'), 'evidence opens as an overlay popover');
    mainNodes.find(n => n.props.className === 'fm-reply-evidence-trigger').props.onClick();
    mainNodes = all(f.render());
    assert.equal(mainNodes.find(n => n.props.className === 'fm-reply-popover'), undefined);
    const seedBtn = mainNodes.find(n => String(n.props.className || '').includes('fm-seed-button'));
    assert.ok(seedBtn && !seedBtn.props.disabled);
    await seedBtn.props.onClick();
    assert.equal(discoveryPayloads.length, 1);
    assert.equal(discoveryPayloads[0].seedTrack?.providerTrackId, '99');
    mainNodes = all(f.render());
    assert.ok(mainNodes.some(n => String(n.props.className || '').includes('fm-seed-note') && String(n.children[0]).includes('絮雪')));
    // Seed discovery notice auto-clears after 3 seconds.
    await new Promise(resolve => setTimeout(resolve, 3100));
    mainNodes = all(f.render());
    assert.equal(mainNodes.some(n => String(n.props.className || '').includes('fm-seed-note')), false);

    // Floating record drawer stays minimal without the companion box.
    const surface = f.renderOverlay();
    surface.props.ref.current = { getBoundingClientRect: () => ({ width: 960, height: 600 }) };
    flush();
    all(f.renderOverlay()).find(n => n.props.className === 'fm-record').props.onClick();
    const floatNodes = all(f.renderOverlay());
    assert.equal(floatNodes.find(n => n.props.className === 'fm-record-companion'), undefined);
  } finally {
    for (const cleanup of cleanups) cleanup();
    f.dispose();
  }
});

test('expanded floating record shows synced current lyric with streaming reveal and timed left push for long lines', async () => {
  const shortPlan = lyricStreamPlan({ textWidth: 120, viewportWidth: 262, lineWindowMs: 4000 });
  assert.equal(shortPlan.overflow, 0);
  assert.equal(shortPlan.pushDelayMs, 0);
  assert.equal(shortPlan.pushMs, 0);
  assert.ok(shortPlan.streamMs >= 420 && shortPlan.streamMs <= 1800);

  const longPlan = lyricStreamPlan({ textWidth: 420, viewportWidth: 262, lineWindowMs: 4500 });
  assert.equal(longPlan.overflow, 158);
  assert.ok(longPlan.pushDelayMs > 0 && longPlan.pushDelayMs < longPlan.streamMs);
  assert.ok(longPlan.pushMs >= 240);
  assert.equal(longPlan.pushDelayMs + longPlan.pushMs, longPlan.streamMs);

  assert.match(css, /@keyframes fm-lyric-stream/);
  assert.match(css, /@keyframes fm-lyric-push/);
  assert.match(css, /\.fm-float\[data-motion=full\]\s+\.fm-record-lyric\[data-animate=true\]\s+\.fm-record-lyric-track\[data-stream=run\]\[data-overflow=true\]/);
  assert.match(css, /\.fm-float\[data-motion=full\]\s+\.fm-record-lyric\[data-playing=false\]\s+\.fm-record-lyric-track/);

  let lyricCalls = 0, lastSignal = null;
  let paused = false;
  const current = () => ({
    ...snapshot(1), paused, status: paused ? 'paused' : 'playing',
    current: { playInstanceId: 'pi-lyric', positionMs: 12_000,
      track: { provider: 'netease', providerTrackId: '99', title: '絮雪', artist: 'COP / 洛天依', durationMs: 232_000 } },
  });
  const layoutEffects = [], passiveEffects = [], cleanups = [];
  const f = fixture(async (_channel, endpoint, _payload, signal) => {
    if (endpoint === 'fishfm/lyrics') {
      lyricCalls += 1;
      lastSignal = signal;
      return { ok: true, value: { lyrics: {
        status: 'synced',
        lines: [
          { id: 'l0', startMs: 0, text: '前奏渐起' },
          { id: 'l1', startMs: 10_000, text: '在这漫长而寂静的冬夜里我依然记得你转身时的笑容与雪花' },
          { id: 'l2', startMs: 15_000, text: '雪落无声' },
        ],
      } } };
    }
    return state(current());
  }, new Map(), layoutEffects, passiveEffects);
  const flush = () => {
    for (const queue of [layoutEffects, passiveEffects]) {
      while (queue.length) {
        const cleanup = queue.shift()();
        if (typeof cleanup === 'function') cleanups.push(cleanup);
      }
    }
  };
  try {
    await f.controller.refresh();
    const surface = f.renderOverlay();
    surface.props.ref.current = { getBoundingClientRect: () => ({ width: 960, height: 600 }) };
    flush();

    // Hover preview alone never requests lyrics.
    all(f.renderOverlay()).find(n => n.props.className === 'fm-float').props.onPointerEnter({ pointerType: 'mouse', buttons: 0 });
    f.renderOverlay();
    flush();
    assert.equal(lyricCalls, 0);

    // Expanding fetches lyrics and mounts the active line above the timeline.
    all(f.renderOverlay()).find(n => n.props.className === 'fm-record').props.onClick();
    f.renderOverlay();
    flush();
    await tick();
    assert.equal(lyricCalls, 1);

    const nodes = all(f.renderOverlay());
    const lyric = nodes.find(n => n.props.className === 'fm-record-lyric');
    assert.ok(lyric, 'expanded drawer renders current synced lyric');
    assert.equal(lyric.props['data-playing'], true);
    assert.equal(lyric.props['data-animate'], true);
    const viewport = nodes.find(n => n.props.className === 'fm-record-lyric-viewport');
    const trackEl = nodes.find(n => n.props.className === 'fm-record-lyric-track');
    const textEl = nodes.find(n => n.props.className === 'fm-record-lyric-text');
    assert.equal(textEl.children[0], '在这漫长而寂静的冬夜里我依然记得你转身时的笑容与雪花');
    const propsMap = new Map();
    const textProps = new Map();
    viewport.props.ref.current = { clientWidth: 282, dataset: {} };
    trackEl.props.ref.current = { dataset: {}, style: { setProperty: (k, v) => propsMap.set(k, v) } };
    textEl.props.ref.current = { scrollWidth: 420, style: { setProperty: (k, v) => textProps.set(k, v) } };
    flush();
    assert.equal(viewport.props.ref.current.dataset.overflow, 'true');
    assert.equal(trackEl.props.ref.current.dataset.stream, 'run');
    assert.equal(propsMap.get('--fm-lyric-shift'), '-158px');
    assert.ok(textProps.get('--fm-lyric-stream-ms')?.endsWith('ms'));

    // Collapsing aborts the active lyric subscription cleanly.
    all(f.renderOverlay()).find(n => n.props.className === 'fm-record').props.onClick();
    f.renderOverlay();
    for (const cleanup of cleanups.splice(0)) cleanup();
    assert.equal(lastSignal?.aborted, true);
  } finally {
    for (const cleanup of cleanups) cleanup();
    f.dispose();
  }
});

test('floating record drawer folds out smoothly on close without flashing back to opacity 1', () => {
  const layoutEffects = [], passiveEffects = [], cleanups = [];
  const f = fixture(async () => state(snapshot(1)), new Map(), layoutEffects, passiveEffects);
  const flush = () => {
    for (const queue of [layoutEffects, passiveEffects]) {
      while (queue.length) {
        const cleanup = queue.shift()();
        if (typeof cleanup === 'function') cleanups.push(cleanup);
      }
    }
  };
  try {
    assert.match(css, /\.fm-float-drawer\[data-phase=exit\]\s*\{[^}]*forwards/);
    assert.match(css, /\.fm-float\[data-motion=full\]\s+\.fm-float-drawer\[data-phase=exit\]\s*\{[^}]*fm-record-fold[^}]*forwards/);
    assert.match(css, /\.fm-float\[data-motion=full\]\s+\.fm-float-drawer\[data-expanded=true\]\[data-phase=exit\]\s*\{[^}]*fm-record-fold-detail[^}]*forwards/);
    assert.match(css, /\.fm-float\[data-motion=off\]\s+\.fm-float-drawer\[data-phase=exit\]\s*\{[^}]*opacity:0/);

    const surface = f.renderOverlay();
    surface.props.ref.current = { getBoundingClientRect: () => ({ width: 960, height: 600 }) };
    flush();

    let floatNode = all(f.renderOverlay()).find(n => n.props.className === 'fm-float');
    floatNode.props.onPointerEnter({ pointerType: 'mouse', buttons: 0 });
    let drawer = all(f.renderOverlay()).find(n => n.props.className === 'fm-float-drawer');
    flush();
    assert.equal(drawer.props['data-phase'], 'enter');
    assert.equal(drawer.props['data-expanded'], false);

    floatNode = all(f.renderOverlay()).find(n => n.props.className === 'fm-float');
    floatNode.props.onPointerLeave();
    drawer = all(f.renderOverlay()).find(n => n.props.className === 'fm-float-drawer');
    assert.equal(drawer.props['data-phase'], 'exit');
    assert.equal(drawer.props['aria-hidden'], true);
    const self = {};
    drawer.props.onAnimationEnd({ target: self, currentTarget: self });
    assert.equal(all(f.renderOverlay()).find(n => n.props.className === 'fm-float-drawer'), undefined);

    // Closing an expanded drawer keeps its expanded geometry and detail mounted during exit.
    const disc = all(f.renderOverlay()).find(n => n.props.className === 'fm-record');
    disc.props.onClick();
    drawer = all(f.renderOverlay()).find(n => n.props.className === 'fm-float-drawer');
    flush();
    assert.equal(drawer.props['data-expanded'], true);
    assert.ok(all(drawer).some(n => n.props.className === 'fm-record-detail'));

    all(f.renderOverlay()).find(n => n.props.className === 'fm-record').props.onClick();
    drawer = all(f.renderOverlay()).find(n => n.props.className === 'fm-float-drawer');
    assert.equal(drawer.props['data-phase'], 'exit');
    assert.equal(drawer.props['data-expanded'], true);
    assert.ok(all(drawer).some(n => n.props.className === 'fm-record-detail'));
    drawer.props.onAnimationEnd({ target: self, currentTarget: self });
    assert.equal(all(f.renderOverlay()).find(n => n.props.className === 'fm-float-drawer'), undefined);
  } finally {
    for (const cleanup of cleanups) cleanup();
    f.dispose();
  }
});

test('resetting a legacy position never resurrects the old edge or changes visibility', () => {
  const storage = new Map([['fishfm.widget.position.v1', JSON.stringify({ edge: 'left', top: 5000 })]]);
  const make = () => fixture(async () => state(snapshot(1)), storage);
  const f = make();
  try {
    assert.equal(f.controller.getSnapshot().widgetPosition.top, 5000);
    all(f.render()).find(n => n.type === 'button' && n.children.includes('电台设置')).props.onClick();
    const widget = () => all(all(f.render()).find(n => n.props['data-tile-id'] === 'widget'));
    widget().find(n => n.props['aria-label'] === '显示唱片悬浮窗').props.onClick();
    widget().find(n => n.children.includes('重置位置')).props.onClick();
    assert.equal(f.renderOverlay(), null);
  } finally { f.dispose(); }
  const restored = make();
  try {
    assert.equal(restored.controller.getSnapshot().widgetPosition, null);
    assert.equal(restored.controller.getSnapshot().widgetVisible, false);
  } finally { restored.dispose(); }
});

test('unknown core errors keep the service online while only core loss marks it offline', async () => {
  let code = 'internal';
  const f = fixture(async (_channel, endpoint) => endpoint === 'fishfm/command'
    ? { ok: false, error: { code, message: '内部错误' } } : state(snapshot(1)));
  const off = f.controller.subscribe(() => {});
  try {
    await tick(); await f.controller.command('pause');
    assert.equal(f.controller.getSnapshot().connected, true, 'Core 应答过的内部错误不等于连接中断');
    code = 'core_unavailable';
    await f.controller.command('pause');
    assert.equal(f.controller.getSnapshot().connected, false, 'Core 不可达才标记连接中断');
    assert.match(f.controller.getSnapshot().error, /core_unavailable/);
  } finally { off(); f.dispose(); }
});

test('the floating drawer shows operation errors with the same recovery actions as the panel', async () => {
  const f = fixture(async (_channel, endpoint) => endpoint === 'fishfm/command'
    ? { ok: false, error: { code: 'no_candidates', message: '现在没有可自动播放的歌曲。' } }
    : { ok: true, value: { snapshot: snapshot(1), platforms: {}, insights: { recommendationMode: 'llm', feedback: { version: 1 } } } });
  const overlayRegistration = f.registrations.find(r => r.options.name === 'shell.overlay');
  overlayRegistration.options.inject = () => ({ controller: f.controller, layout: { selectPanel() {} } });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    let nodes = all(f.renderOverlay());
    nodes.find(n => n.props['aria-expanded'] === false && n.props['aria-controls'] === 'fishfm-quick-controls').props.onClick();
    nodes = all(f.renderOverlay());
    const next = nodes.find(n => n.props['aria-label'] === '播放下一首');
    await next.props.onClick();
    await tick();
    nodes = all(f.renderOverlay());
    const alerts = nodes.filter(n => n.props.role === 'alert');
    assert.ok(alerts.some(n => JSON.stringify(n.children).includes('没有可自动播放')), '操作错误在悬浮抽屉内可见');
    assert.ok(alerts.some(n => JSON.stringify(n.children).includes('重新核对歌单')), 'LLM 无候选时提供与主面板一致的核对入口');
  } finally { off(); f.dispose(); }
});


test('pending next gives immediate feedback, coalesces duplicate clicks and lets pause supersede late replies', async t => {
  for (const lateFailure of [false, true]) await t.test(lateFailure ? 'late failure' : 'late success', async () => {
    let releaseNext;
    const calls = [];
    const playing = revision => ({ ...snapshot(revision), paused: false, status: 'playing',
      current: { playInstanceId: 'song', track: { provider: 'netease', providerTrackId: '1', title: 'Song' } } });
    const f = fixture(async (_channel, endpoint, payload, signal) => {
      calls.push({ endpoint, payload, signal });
      if (endpoint === 'fishfm/command' && payload.type === 'next') return new Promise(resolve => { releaseNext = resolve; });
      if (endpoint === 'fishfm/command') return state({ ...playing(3), paused: true, status: 'paused' });
      return state(playing(1));
    });
    try {
      await f.controller.refresh();
      const next = f.controller.command('next');
      assert.equal(f.controller.getSnapshot().transportPending, 'next');
      const nodes = all(f.render());
      assert.equal(nodes.find(n => n.type === 'button' && n.children.includes('切换中…')).props.disabled, true);
      assert.equal(nodes.find(n => n.type === 'button' && n.children.includes('暂停')).props.disabled, false);
      await f.controller.command('next');
      assert.equal(calls.filter(c => c.payload?.type === 'next').length, 1);
      await f.controller.refresh();
      assert.equal(calls.at(-1).payload.playbackOnly, true, 'polling continues while the command is pending');
      await f.controller.command('pause');
      assert.equal(calls.find(c => c.payload?.type === 'next').signal.aborted, true, 'cancel unacknowledged work; accepted commands remain owned by Core');
      assert.equal(f.controller.getSnapshot().snapshot.paused, true);
      assert.equal(f.controller.getSnapshot().busy, false, 'superseded next no longer holds the UI lock');
      releaseNext(lateFailure ? { ok: false, error: { code: 'media_unavailable', message: 'Old next failed' } } : state(playing(2)));
      await next;
      assert.equal(f.controller.getSnapshot().snapshot.paused, true);
      assert.equal(f.controller.getSnapshot().error, '');
      assert.equal(f.controller.getSnapshot().transportPending, null);
    } finally { f.dispose(); }
  });
});

test('resolving audio keeps pause available and uses playback-only reads until ready', async () => {
  const calls = [];
  let resolving = false;
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint === 'fishfm/command') resolving = true;
    return state({ ...snapshot(calls.length), paused: false, status: resolving ? 'resolving' : 'playing',
      current: { playInstanceId: 'song', track: { provider: 'netease', providerTrackId: '1' } } });
  });
  try {
    await f.controller.refresh(); await f.controller.command('next');
    assert.equal(f.controller.getSnapshot().transportPending, null);
    assert.equal(all(f.render()).find(n => n.type === 'button' && n.children.includes('暂停')).props.disabled, false);
    await f.controller.refresh(); assert.equal(calls.at(-1).payload.playbackOnly, true);
    resolving = false; await f.controller.refresh(); await f.controller.refresh();
    assert.ok(calls.at(-1).payload.library, 'normal projections resume after audio is ready');
  } finally { f.dispose(); }
});

test('slow import keeps playback controls and polling available without accepting stale playback', async () => {
  let complete, polls = 0, paused = false, platformSignal;
  const f = fixture(async (_channel, endpoint, payload, signal) => {
    if (endpoint === 'fishfm/import') { platformSignal = signal; return new Promise(resolve => { complete = resolve; }); }
    if (endpoint === 'fishfm/command') { assert.equal(payload.type, 'pause'); paused = true; }
    if (endpoint === 'fishfm/state') polls++;
    return state({ ...snapshot(paused ? 2 : 1), paused, current: { track: { provider: 'netease', providerTrackId: '1' } } });
  });
  try {
    await f.controller.refresh();
    const pending = f.controller.platformAction('import', 'netease');
    assert.equal(f.controller.getSnapshot().platformBusy, true);
    assert.equal(f.controller.getSnapshot().busy, false);
    const pause = all(f.render()).find(n => n.type === 'button' && n.children.includes('暂停'));
    assert.equal(pause.props.disabled, false);
    await f.controller.refresh(); assert.equal(polls, 2);
    await f.controller.command('pause');
    assert.equal(platformSignal.aborted, false, 'pause must not abort the independent import');
    complete(state({ ...snapshot(1), paused: false })); await pending;
    assert.equal(f.controller.getSnapshot().snapshot.paused, true);
    assert.equal(f.controller.getSnapshot().platformBusy, false);
  } finally { f.dispose(); }
});

test('platform failures distinguish disconnection, live business errors and successful state recovery', async () => {
  let actionError = new Error('transport disconnected'), recovery = 'offline', starting = true;
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint !== 'fishfm/state') throw actionError;
    if (!starting && recovery === 'offline') throw new Error('state disconnected');
    if (!starting && recovery === 'core') return { ok: false, error: { code: 'core_unavailable', message: 'Core lost' } };
    return state(snapshot(1));
  });
  try {
    await f.controller.refresh(); starting = false;
    await f.controller.platformAction('playlists', 'netease');
    assert.equal(f.controller.getSnapshot().connected, false);
    assert.match(f.controller.getSnapshot().notice, /读取歌单失败/);
    assert.equal(f.controller.getSnapshot().login, null);
    recovery = 'online'; await f.controller.refresh();
    actionError = Object.assign(new Error('platform failed'), { code: 'provider_failure' });
    await f.controller.platformAction('discovery', 'netease');
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.match(f.controller.getSnapshot().notice, /刷新推荐失败/);
    recovery = 'core'; await f.controller.platformAction('logout', 'netease');
    assert.equal(f.controller.getSnapshot().connected, false);
    assert.match(f.controller.getSnapshot().notice, /退出登录未确认/);
    recovery = 'online'; await f.controller.refresh();
    actionError = new Error('temporary transport failure');
    await f.controller.platformAction('playlists', 'netease');
    assert.equal(f.controller.getSnapshot().connected, true, 'successful recovery proves connectivity');
  } finally { f.dispose(); }
});

const reviewLibrary = (total, query = '', offset = 0) => ({ total, matched: total, query, offset, limit: 12, tracks: [] });
const reviewState = (revision, total) => ({ ok: true, value: { snapshot: snapshot(revision),
  platforms: { netease: { installed: true, account: { status: 'authorized' } } }, library: reviewLibrary(total), features: { importSources: true } } });

async function libraryFixture(t) {
  const replies = new Map(), calls = [], commands = [];
  const host = createCoreHost({ playbackMode: 'fake', stateIntervalMs: 60_000, provider: new FakeProvider(),
    output: { write(raw) { const answer = JSON.parse(raw); replies.set(answer.id, answer); } } });
  await host.start();
  t.after(() => host.close());
  async function request(message) {
    const id = String(calls.push(message.type));
    await host.handle({ ...message, id });
    const reply = replies.get(id);
    assert.equal(reply.ok, true);
    return reply;
  }
  const api = createSettingsHandler({ async start() {}, request, command(command) {
    commands.push(command.type);
    return request({ type: 'command', command });
  } });
  // Delay delivery only, after Core has already read the requested page.
  let held;
  const holdNext = endpoint => {
    const gate = Promise.withResolvers(), captured = Promise.withResolvers();
    held = { endpoint, gate, captured };
    t.after(gate.resolve);
    return { ready: captured.promise, release: gate.resolve };
  };
  const f = fixture(async (_channel, endpoint, ...args) => {
    const delay = held?.endpoint === endpoint ? held : null;
    if (delay) held = null;
    const result = await api(endpoint, ...args);
    if (delay) { delay.captured.resolve(result); await delay.gate.promise; }
    return result;
  });
  t.after(() => f.dispose());
  const otherWindow = (type, value) => request({ type: 'command', command: { type, value } });
  const reads = () => calls.filter(type => type === 'library').length;
  const current = f.controller.getSnapshot;
  const add = id => {
    const track = { provider: 'netease', providerTrackId: String(id), title: 'Search ' + id };
    host.store.upsertTrack(track, 1);
    host.store.addEnvironmentEntry({ track, source: 'liked' }, 1);
    return track;
  };
  return { f, host, commands, holdNext, otherWindow, reads, current, add };
}

test('steady polls keep the accepted page until another writer changes metadata or library membership', async t => {
  const { f, host, reads, current, add } = await libraryFixture(t);
  for (let i = 1; i <= 15; i++) add(i);
  let renders = 0;
  const off = f.controller.subscribe(() => renders++);
  t.after(off);
  await tick();
  const original = reads(), before = renders;
  assert.equal(current().library.total, 15);
  for (let i = 0; i < 5; i++) await f.controller.refresh();
  assert.equal(reads(), original);
  assert.equal(renders, before);
  await f.controller.queryLibrary(' Search ', 12);
  assert.equal(current().library.offset, 12);
  assert.equal(reads(), original + 1);
  const page = current().library;
  const first = page.tracks[0];
  host.store.upsertTrack(first, 2); // timestamp only
  host.store.upsertTrack({ ...first, providerTrackId: 'not-imported' }, 3);
  await f.controller.refresh(); await tick();
  assert.equal(current().library, page);
  assert.equal(reads(), original + 1);
  const revision = host.core.state.revision;
  host.store.upsertTrack({ ...first, title: 'Changed metadata' }, 4);
  await f.controller.refresh(); await tick();
  assert.equal(current().library.matched, 14);
  assert.equal(current().library.query, 'Search');
  assert.equal(current().library.offset, 12);
  assert.equal(reads(), original + 2);
  f.setHidden(true);
  host.store.db.exec('DELETE FROM user_environment');
  for (const interval of f.intervals) interval();
  await tick();
  assert.equal(reads(), original + 2);
  f.setHidden(false); await tick();
  assert.equal(current().library.total, 0);
  assert.equal(current().library.offset, 0);
  assert.equal(reads(), original + 3);
  add(90);
  await f.controller.refresh(); await tick();
  assert.equal(current().library.tracks[0].title, 'Search 90');
  assert.equal(reads(), original + 4);
  assert.equal(host.core.state.revision, revision, 'library changes need not move the playback revision');
});

async function manualLibrary(t, { unstamped = false } = {}) {
  const client = await libraryFixture(t);
  if (unstamped) client.host.store.libraryRevision = () => { throw new Error('no library stamp'); };
  const { f, commands, otherWindow } = client;
  client.add(1);
  await otherWindow('setListening', false);
  const subscribe = () => f.controller.subscribe(() => {});
  const off = subscribe();
  await tick();
  const button = label => all(f.render()).find(n => n.type === 'button' && n.children.includes(label)).props;
  assert.equal(button('开始听歌').disabled, false);
  const cannotStart = async () => {
    const disabled = button('开始听歌').disabled;
    await f.controller.playOrPause();
    assert.deepEqual({ disabled, commands }, { disabled: true, commands: [] });
  };
  return { ...client, subscribe, off, button, cannotStart };
}

test('resubscribing waits for validation before starting from a library cleared while hidden', async t => {
  const { off, subscribe, otherWindow, holdNext, cannotStart, current } = await manualLibrary(t);
  off();
  await otherWindow('resetLibrary', { clearFeedback: false });
  const validation = holdNext('fishfm/state');
  subscribe();
  await validation.ready;
  await cannotStart();
  validation.release(); await tick();
  assert.equal(current().library.total, 0);
  await cannotStart();
});

test('resubscribing reuses a stable page and never blocks pause during validation', async t => {
  const { f, host, off, subscribe, reads, button, commands, holdNext } = await manualLibrary(t);
  const before = reads();
  off();
  const hide = subscribe();
  await tick();
  assert.equal(reads(), before);
  assert.equal(button('开始听歌').disabled, false);
  await button('开始听歌').onClick();
  await host.core.waitForIdle(); await f.controller.refresh();
  hide();
  const validation = holdNext('fishfm/state');
  subscribe();
  await validation.ready;
  const pause = button('暂停');
  assert.equal(pause.disabled, false);
  await pause.onClick();
  validation.release(); await tick();
  assert.deepEqual(commands, ['requestTrack', 'pause']);
  assert.equal(host.core.snapshot().paused, true);
});

test('a poll during a slow search invalidates a cleared library before the old page arrives', async t => {
  const { f, otherWindow, holdNext, cannotStart, current, reads } = await manualLibrary(t);
  const slow = holdNext('fishfm/library');
  const search = f.controller.queryLibrary('Search');
  assert.equal((await slow.ready).value.library.total, 1);
  const before = reads();
  await otherWindow('resetLibrary', { clearFeedback: false });
  await f.controller.refresh();
  await f.controller.refresh();
  assert.equal(reads(), before, 'validation must not duplicate or cancel the slow search');
  await cannotStart();
  const fresh = holdNext('fishfm/library');
  slow.release(); await tick();
  assert.equal(reads(), before + 1);
  await cannotStart();
  fresh.release(); await search;
  await f.controller.refresh(); await tick();
  assert.equal(reads(), before + 1);
  assert.equal(current().library.query, 'Search');
  assert.equal(current().library.total, 0);
});

test('a delayed poll rechecks the search result that arrived while it was waiting', async t => {
  const { f, otherWindow, holdNext, cannotStart, current } = await manualLibrary(t);
  const slow = holdNext('fishfm/library');
  const search = f.controller.queryLibrary('Search');
  await slow.ready;
  await otherWindow('resetLibrary', { clearFeedback: false });
  const validation = holdNext('fishfm/state');
  const poll = f.controller.refresh();
  await validation.ready;
  slow.release(); await search;
  validation.release(); await poll; await tick();
  await cannotStart();
  assert.equal(current().library.total, 0);
  assert.equal(current().library.query, 'Search');
});

test('a search started while a cache miss is on its way cannot keep the old first song playable', async t => {
  const { f, otherWindow, holdNext, cannotStart, current, reads } = await manualLibrary(t);
  await otherWindow('resetLibrary', { clearFeedback: false });
  const validation = holdNext('fishfm/state');
  const poll = f.controller.refresh();
  await validation.ready;
  const before = reads();
  const slow = holdNext('fishfm/library');
  const search = f.controller.queryLibrary('Search');
  await slow.ready;
  validation.release(); await poll;
  await cannotStart();
  slow.release(); await search;
  assert.equal(current().library.total, 0);
  assert.equal(reads(), before + 1, 'accept a matching new page without another read');
});

for (const unstamped of [false, true]) test(`a missing validation stamp triggers one fresh search without looping (unstamped from start: ${unstamped})`, async t => {
  const { f, host, otherWindow, holdNext, cannotStart, reads, current } = await manualLibrary(t, { unstamped });
  const slow = holdNext('fishfm/library');
  const search = f.controller.queryLibrary('Search');
  await slow.ready;
  const before = reads();
  await f.controller.refresh();
  host.store.libraryRevision = () => { throw new Error('optional stamp unavailable'); };
  await otherWindow('resetLibrary', { clearFeedback: false });
  await f.controller.refresh();
  await cannotStart();
  const fresh = holdNext('fishfm/library');
  slow.release(); await tick();
  assert.equal(reads(), before + 1);
  await f.controller.refresh();
  fresh.release(); await search;
  assert.equal(reads(), before + 1);
  assert.equal(current().library.total, 0);
  await cannotStart();
});

test('an invalidated library cannot start a removed song while reloading or after failure', async () => {
  const commands = [];
  let finish, mode = 'initial';
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/library') return new Promise(resolve => { finish = resolve; });
    if (endpoint === 'fishfm/command') commands.push(payload.type);
    const value = snapshot(mode === 'playing' ? 2 : 1);
    value.settings.listening = false;
    if (endpoint === 'fishfm/playlists') return { ok: true, value: { snapshot: value, libraryPending: true } };
    if (mode === 'playing') {
      value.current = { playInstanceId: 'current', track: feedbackItem.track };
      value.paused = false;
    }
    if (mode === 'initial') return { ok: true, value: { snapshot: value,
      library: { ...reviewLibrary(1), revision: 'old', firstTrack: feedbackItem.track } } };
    return { ok: true, value: { snapshot: value, libraryPending: mode === 'removed' } };
  });
  const disabled = () => all(f.render()).find(n => n.children.includes('开始听歌')).props.disabled;
  try {
    await f.controller.refresh();
    assert.equal(disabled(), false);
    await f.controller.platformAction('playlists', 'netease');
    assert.equal(disabled(), false, 'a slow playlist read does not invalidate the cached first track');
    finish({ ok: true, value: { library: f.controller.getSnapshot().library } }); await tick();
    mode = 'removed'; await f.controller.refresh();
    assert.equal(disabled(), true);
    await f.controller.playOrPause();
    finish({ ok: false, error: { code: 'read_failed' } }); await tick();
    assert.equal(disabled(), true);
    await f.controller.playOrPause();
    assert.deepEqual(commands, []);
    mode = 'playing'; await f.controller.refresh(); await f.controller.playOrPause();
    assert.deepEqual(commands, ['pause']);
  } finally { f.dispose(); }
});

test('hidden overlays do not keep polling and visibility restores the active subscription once', async () => {
  let reads = 0, toggles = 0;
  const f = fixture(async () => reviewState(++reads, 2));
  const unwatch = f.controller.subscribeVisibility(() => toggles++);
  try {
    f.controller.setWidgetVisible(false);
    f.controller.setSpectrumVisible(false);
    assert.equal(toggles, 2);
    assert.equal(f.intervals.size, 0);
    f.setHidden(true);
    const off = f.controller.subscribe(() => {});
    await tick();
    assert.equal(reads, 0);
    f.setHidden(false); await tick();
    assert.equal(reads, 1);
    off();
    f.setHidden(true); f.setHidden(false); await tick();
    assert.equal(reads, 1);
    assert.equal(f.intervals.size, 0);
    f.controller.setWidgetVisible(true);
    assert.equal(toggles, 3);
  } finally { unwatch(); f.dispose(); }
});

test('a failed platform operation cannot roll back a search issued during its recovery read', async () => {
  const slow = Promise.withResolvers(), started = Promise.withResolvers();
  let recovering = false;
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/import') {
      recovering = true;
      return { ok: false, error: { code: 'provider_failure' } };
    }
    if (endpoint === 'fishfm/library') {
      return { ok: true, value: { library: { ...reviewLibrary(40, payload.query, payload.offset), revision: 'new' } } };
    }
    if (recovering) { started.resolve(); return slow.promise; }
    return reviewState(1, 40);
  });
  try {
    await f.controller.refresh();
    const importing = f.controller.platformAction('import', 'netease');
    await started.promise;
    await f.controller.queryLibrary('latest', 12);
    slow.resolve(reviewState(2, 40));
    await importing;
    assert.equal(f.controller.getSnapshot().library.query, 'latest');
    assert.equal(f.controller.getSnapshot().library.offset, 12);
  } finally { f.dispose(); }
});

test('a cached library never masks a changed platform status or discovery pool at the same revision', async () => {
  let login = 'authorized', count = 5, online = true;
  const requests = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    requests.push(payload);
    if (!online) return { ok: false, error: { code: 'core_exited' } };
    const reply = reviewState(1, 20);
    reply.value.library.revision = 'cache:1';
    reply.value.platforms.netease.account.status = login;
    reply.value.snapshot.discovery = { playbackPool: { available: count } };
    if (payload.knownLibrary) delete reply.value.library;
    return reply;
  });
  try {
    await f.controller.refresh();
    login = 'expired'; count--;
    await f.controller.refresh();
    assert.equal(requests.at(-1).knownLibrary, 'cache:1');
    assert.equal(f.controller.getSnapshot().platforms.netease.account.status, login);
    assert.equal(f.controller.getSnapshot().snapshot.discovery.playbackPool.available, count);
    online = false; await f.controller.refresh();
    online = true; await f.controller.refresh();
    assert.equal(requests.at(-1).knownLibrary, undefined, 'a reconnect forces a full read');
  } finally { f.dispose(); }
});

for (const [action, total] of [['import', 5], ['resetLibrary', 0], ['undoTasteReset', 7]]) test(`review: ${action} invalidates a late independent library reply`, async () => {
  let finishOld, oldSignal;
  const f = fixture(async (_channel, endpoint, _payload, signal) => {
    if (endpoint === 'fishfm/library') { oldSignal = signal; return new Promise(resolve => { finishOld = resolve; }); }
    if (endpoint === 'fishfm/state') { const reply = reviewState(1, 9); delete reply.value.library; reply.value.libraryPending = true; return reply; }
    return { ...reviewState(2, total), value: { ...reviewState(2, total).value, imported: { source: 'liked', imported: total, total } } };
  });
  try {
    await f.controller.refresh(); await tick();
    if (action === 'import') await f.controller.platformAction('import', 'netease'); else await f.controller.command(action);
    assert.equal(f.controller.getSnapshot().library.total, total);
    finishOld({ ok: true, value: { library: reviewLibrary(9) } }); await tick();
    assert.equal(f.controller.getSnapshot().library.total, total, 'a pre-write reply cannot reverse the acknowledged library');
    assert.equal(oldSignal.aborted, true);
    assert.equal(f.controller.getSnapshot().libraryBusy, false);
  } finally { f.dispose(); }
});

test('review: import also invalidates library data in a late state poll', async () => {
  let finishPoll, polls = 0;
  const f = fixture(async (_channel, endpoint) => endpoint === 'fishfm/state' && ++polls > 1
    ? new Promise(resolve => { finishPoll = resolve; }) : reviewState(endpoint === 'fishfm/import' ? 2 : 1, endpoint === 'fishfm/import' ? 5 : 9));
  try {
    await f.controller.refresh(); const poll = f.controller.refresh();
    await f.controller.platformAction('import', 'netease');
    finishPoll(reviewState(1, 9)); await poll;
    assert.equal(f.controller.getSnapshot().library.total, 5);
    assert.equal(f.controller.getSnapshot().snapshot.revision, 2);
  } finally { f.dispose(); }
});

test('review: import preserves a newer query and reloads it against the changed library', async () => {
  let finishImport, finishOldQuery, reads = 0; const queries = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/import') return new Promise(resolve => { finishImport = resolve; });
    if (endpoint === 'fishfm/library') { queries.push({ ...payload });
      return ++reads === 1 ? new Promise(resolve => { finishOldQuery = resolve; })
        : { ok: true, value: { library: reviewLibrary(30, payload.query, payload.offset) } };
    }
    return reviewState(1, 20);
  });
  try {
    await f.controller.refresh(); const importing = f.controller.platformAction('import', 'netease');
    const query = f.controller.queryLibrary('new query', 12);
    finishImport(reviewState(2, 30)); await importing; await tick();
    finishOldQuery({ ok: true, value: { library: reviewLibrary(20, 'new query', 12) } }); await query; await tick();
    assert.equal(f.controller.getSnapshot().library.total, 30);
    assert.equal(f.controller.getSnapshot().library.query, 'new query');
    assert.equal(f.controller.getSnapshot().library.offset, 12);
    assert.equal(queries.length, 2, 'restart the selected query once after the write, not with the old response page');
    assert.equal(queries[1].query, 'new query');
  } finally { f.dispose(); }
});

for (const action of ['import', 'playlists']) test(`review: deferred ${action} reply starts the independent library read`, async () => {
  let reads = 0;
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/state') return reviewState(1, 0);
    if (endpoint === 'fishfm/library') { reads++; return { ok: true, value: { library: reviewLibrary(5) } }; }
    const reply = reviewState(2, 5); delete reply.value.library; reply.value.libraryPending = true; reply.value.imported = { source: 'liked', total: 5 }; return reply;
  });
  try {
    await f.controller.refresh(); await f.controller.platformAction(action, 'netease'); await tick();
    assert.equal(reads, 1);
    assert.equal(f.controller.getSnapshot().library.total, 5);
  } finally { f.dispose(); }
});

test('review: logout retains platform read errors and a later platform reply clears them', async () => {
  let loggedOut = false, failed = true;
  const api = createSettingsHandler({ async start() {}, async request(m) {
    if (m.type === 'logout') { loggedOut = true; return {}; }
    if (m.type === 'platforms') {
      if (loggedOut && failed) throw Object.assign(new Error('fixture failed'), { code: 'read_failed' });
      return { platforms: { netease: { installed: true, account: { status: loggedOut ? 'login_required' : 'authorized' } } } };
    }
    if (m.type === 'snapshot') return { snapshot: snapshot(loggedOut ? 2 : 1) };
    if (m.type === 'library') return { library: reviewLibrary(0) };
    if (m.type === 'persona') return { persona: null };
    if (m.type === 'playlists') return { playlists: [] };
    return { insights: {} };
  } });
  const f = fixture((_c, endpoint, payload, signal) => api(endpoint, payload, signal));
  try {
    await f.controller.refresh(); await f.controller.platformAction('logout', 'netease');
    assert.match(f.controller.getSnapshot().platformError, /read_failed/);
    assert.equal(f.controller.getSnapshot().connected, true);
    assert.equal(f.controller.getSnapshot().platforms.netease, undefined, 'unknown platform status is not cached authorization');
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('电台设置')).props.onClick();
    assert.equal(all(f.render()).some(n => n.type === 'button' && n.children.includes('导入我的音乐') && !n.props.disabled), false);
    assert.ok(all(f.render()).some(n => n.children.includes('重试连接状态')));
    failed = false; await f.controller.platformAction('playlists', 'netease');
    assert.equal(f.controller.getSnapshot().platformError, '');
    assert.ok(all(f.render()).some(n => n.type === 'button' && n.children.includes('扫码登录') && !n.props.disabled));
  } finally { f.dispose(); }
});

for (const partial of [false, true]) test(`review: old polls cannot revive authorization or erase a platform error (partial=${partial})`, async () => {
  let finishPoll, polls = 0;
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/state') return ++polls === 1 ? reviewState(1, 0) : new Promise(resolve => { finishPoll = resolve; });
    const reply = reviewState(2, 0); reply.value.login = null;
    if (partial) { delete reply.value.platforms; reply.value.platformError = '平台读取失败 (read_failed)'; }
    else reply.value.platforms.netease.account.status = 'login_required';
    return reply;
  });
  try {
    await f.controller.refresh(); const poll = f.controller.refresh();
    await f.controller.platformAction('logout', 'netease');
    finishPoll(reviewState(1, 0)); await poll;
    if (partial) { assert.match(f.controller.getSnapshot().platformError, /read_failed/); assert.equal(f.controller.getSnapshot().platforms.netease, undefined); }
    else assert.equal(f.controller.getSnapshot().platforms.netease.account.status, 'login_required');
    assert.equal(f.controller.getSnapshot().snapshot.revision, 2);
  } finally { f.dispose(); }
});

test('review: platform replies preserve library errors and clear them only when library data recovers', async () => {
  let failed = false;
  const api = createSettingsHandler({ async start() {}, async request(m) {
    if (m.type === 'snapshot') return { snapshot: snapshot(1) };
    if (m.type === 'platforms') return { platforms: reviewState(1, 0).value.platforms };
    if (m.type === 'library') { if (failed) throw Object.assign(new Error('fixture failed'), { code: 'read_failed' }); return { library: reviewLibrary(5) }; }
    if (m.type === 'persona') return { persona: null };
    if (m.type === 'playlists') return { playlists: [] };
    return { insights: {} };
  } });
  const f = fixture((_c, endpoint, payload, signal) => api(endpoint, payload, signal));
  try {
    await f.controller.refresh(); failed = true; await f.controller.platformAction('playlists', 'netease');
    assert.match(f.controller.getSnapshot().libraryError, /read_failed/);
    assert.equal(f.controller.getSnapshot().library.total, 5);
    assert.equal(f.controller.getSnapshot().platformError, '');
    failed = false; await f.controller.platformAction('playlists', 'netease');
    assert.equal(f.controller.getSnapshot().libraryError, '');
    assert.equal(f.controller.getSnapshot().library.total, 5);
  } finally { f.dispose(); }
});

test('library RPC ignores old searches and old polls and keeps the selected page in polling', async () => {
  let finishOld, finishPoll, delayPoll = false;
  const calls = [];
  const library = (query = '', offset = 0) => ({ total: 400, matched: query ? 1 : 400, query, offset, limit: 12,
    tracks: [{ provider: 'netease', providerTrackId: query || String(offset), title: query || 'Song', artist: 'Artist' }] });
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint === 'fishfm/library') {
      if (payload.query === 'old') return new Promise(resolve => { finishOld = resolve; });
      return { ok: true, value: { library: library(payload.query, payload.offset) } };
    }
    if (delayPoll) { delayPoll = false; return new Promise(resolve => { finishPoll = resolve; }); }
    return { ...state(snapshot(1)), value: { ...state(snapshot(1)).value, library: library(payload.library.query, payload.library.offset) } };
  });
  try {
    await f.controller.refresh();
    delayPoll = true; const poll = f.controller.refresh();
    const old = f.controller.queryLibrary('old');
    await f.controller.queryLibrary('new');
    finishOld({ ok: true, value: { library: library('old') } }); await old;
    finishPoll({ ok: true, value: { library: library(), snapshot: snapshot(1) } }); await poll;
    assert.equal(f.controller.getSnapshot().library.query, 'new');
    assert.equal(f.controller.getSnapshot().libraryBusy, false);
    await f.controller.queryLibrary('', 312); await f.controller.refresh();
    assert.equal(calls.at(-1).payload.library.offset, 312);
    assert.equal(f.controller.getSnapshot().library.offset, 312);
    all(f.render()).find(node => node.type === 'nav').children.find(button => button.children.includes('电台设置')).props.onClick();
    const nodes = all(f.render());
    assert.ok(nodes.some(n => n.children.includes('27 / 34')));
    await nodes.find(n => n.props['aria-label'] === '下一页曲目').props.onClick();
    assert.equal(calls.at(-1).payload.offset, 324);
  } finally { f.dispose(); }
});

test('manual playback can start from the library while the current search is empty', async () => {
  let sent;
  const firstTrack = { provider: 'netease', providerTrackId: 'first', title: 'First' };
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/command') sent = payload;
    return { ok: true, value: { snapshot: { ...snapshot(1), settings: { ...snapshot(1).settings, listening: false } },
      library: { total: 400, matched: 0, query: 'missing', offset: 0, limit: 12, tracks: [], firstTrack } } };
  });
  try { await f.controller.refresh(); await f.controller.playOrPause(); assert.equal(sent.track.providerTrackId, 'first'); }
  finally { f.dispose(); }
});

test('the console first frame polls playback only and loads the profile when a profile tab is visible', async () => {
  const calls = [];
  let profileReads = 0;
  const playing = { ...snapshot(1), paused: false, status: 'playing',
    current: { playInstanceId: 'inst-1', track: { provider: 'netease', providerTrackId: '1', title: 'Song', artist: 'Artist', durationMs: 180000 } } };
  const f = fixture(async (_channel, endpoint, payload) => {
    calls.push({ endpoint, payload });
    if (endpoint === 'fishfm/profile') {
      profileReads++;
      return { ok: true, value: {
        insights: { feedback: { version: 1, managementVersion: 1, revision: 1, current: 0, liked: 0, reduced: 0 } },
        persona: { generatedAt: 1, policy: { dailyTokens: 1000, maxOutputTokens: 256 },
          ledger: { today: { knownTokens: 0 }, total: { knownTokens: 0, attempts: 0 }, remainingTokens: 1000 } },
        summaryModels: [{ provider: 'p', model: 'm', label: 'M' }],
        features: { personaSummary: true },
      } };
    }
    return { ok: true, value: { snapshot: playing, platforms: {}, library: { total: 1, tracks: [] },
      features: { artwork: { gif: false, dolls: [] } } } };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    const stateCalls = calls.filter(call => call.endpoint === 'fishfm/state');
    assert.ok(stateCalls.length >= 1);
    assert.equal(stateCalls[0].payload.minimal, true, 'the first console poll is the light projection');
    assert.equal(profileReads, 0, 'subscribing alone must not build the profile');
    const nodes = all(f.render());
    assert.ok(nodes.some(node => node.props['aria-label'] === '播放控制'), 'playback controls render before the profile');
    assert.equal(profileReads, 0, 'the fake renderer does not run effects; the panel effect is the production trigger');
    f.controller.ensureProfile();
    await tick();
    assert.equal(profileReads, 1, 'a visible profile tab loads the profile once');
    assert.equal(f.controller.getSnapshot().profileState, 'ready');
    assert.equal(f.controller.getSnapshot().persona.policy.dailyTokens, 1000);
    const receivedAt = f.controller.getSnapshot().personaReceivedAt;
    assert.ok(Number.isFinite(receivedAt));
    await f.controller.refresh();
    assert.equal(f.controller.getSnapshot().personaReceivedAt, receivedAt);
    assert.equal(profileReads, 1, 'the 2.2s light poll never re-reads the profile');
    f.controller.ensureProfile();
    await tick();
    assert.equal(profileReads, 1, 'an already loaded profile is not requested again');
  } finally { off(); f.dispose(); }
});

test('a new playback instance refreshes the loaded profile once while the light poll stays profile-free', async () => {
  let current = 'inst-1', profileReads = 0;
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/profile') {
      profileReads++;
      return { ok: true, value: { insights: { feedback: { version: 1, current: 0 } },
        persona: { generatedAt: 1, policy: {}, ledger: { today: { knownTokens: 0 }, total: { knownTokens: 0, attempts: 0 }, remainingTokens: 0 } },
        summaryModels: [], features: {} } };
    }
    return { ok: true, value: { snapshot: { ...snapshot(1), paused: false, status: 'playing',
      current: { playInstanceId: current, track: { title: 'Song' } } }, platforms: {}, library: { total: 1, tracks: [] } } };
  });
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    f.controller.ensureProfile();
    await tick();
    assert.equal(profileReads, 1);
    await f.controller.refresh();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(profileReads, 1, 'polling the same track keeps the profile');
    current = 'inst-2';
    await f.controller.refresh();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(profileReads, 2, 'a new playback instance refreshes the per-track reply/feedback once');
  } finally { off(); f.dispose(); }
});

test('console tabs mount on first visit and stay mounted while hidden', async () => {
  const f = fixture(async () => state(snapshot(1)));
  const off = f.controller.subscribe(() => {});
  try {
    await tick();
    const pages = () => all(f.render()).filter(node => /-(listen|discover|taste|settings)$/.test(String(node.props.id ?? '')) && node.props.className);
    assert.deepEqual(pages().map(node => node.props.className), ['fm-listen-page'], 'only the visible tab renders on the first frame');
    const nav = () => all(f.render()).find(node => node.type === 'nav');
    nav().children.find(button => button.children.includes('发现记录')).props.onClick();
    assert.deepEqual(pages().map(node => node.props.className), ['fm-listen-page', 'fm-discover-page']);
    assert.equal(pages().find(node => node.props.className === 'fm-discover-page').props.hidden, false);
    nav().children.find(button => button.children.includes('正在听')).props.onClick();
    const mounted = pages();
    assert.equal(mounted.length, 2, 'a visited tab stays mounted after switching away');
    assert.equal(mounted.find(node => node.props.className === 'fm-discover-page').props.hidden, true);
    assert.equal(mounted.find(node => node.props.className === 'fm-listen-page').props.hidden, false);
  } finally { off(); f.dispose(); }
});


test('the panel switches through logout and drops the previous account library even with a late reply', async () => {
  let revision = 1, provider = 'netease';
  const attemptId = 'ba170000-0000-0000-0000-000000000001';
  const deferred = Promise.withResolvers();
  const oldLibrary = { accountRevision: 1, total: 1, tracks: [{ provider: 'netease', providerTrackId: '1', title: 'Old library' }] };
  const current = () => ({
    ok: true, value: {
      snapshot: { ...snapshot(revision), musicAccount: { provider, revision } },
      library: revision === 1 ? oldLibrary : { accountRevision: revision, total: 0, tracks: [] },
      platforms: Object.fromEntries(['netease', 'qq'].map(id => [id, {
        installed: true, account: { status: id === provider ? 'authorized' : 'login_required' },
      }])),
    },
  });
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/library') return payload.query === 'old' ? deferred.promise : current();
    if (endpoint === 'fishfm/logout') {
      assert.equal(payload.provider, 'netease');
      assert.equal(payload.accountRevision, 1);
      revision++; provider = null;
      return { ok: true, value: { ...current().value, library: oldLibrary, login: null } };
    }
    if (endpoint === 'fishfm/login-start') {
      assert.equal(payload.provider, 'qq');
      return { ok: true, value: { ...current().value, login: { provider: 'qq', status: 'waiting', attemptId } } };
    }
    if (endpoint === 'fishfm/login-poll') {
      assert.equal(payload.attemptId, attemptId);
      assert.equal(payload.accountRevision, 2);
      revision++; provider = 'qq';
      return { ok: true, value: { ...current().value, login: { provider: 'qq', status: 'authorized' } } };
    }
    return current();
  });
  try {
    await f.controller.refresh();
    const pendingLibrary = f.controller.queryLibrary('old');
    await f.controller.platformAction('logout', 'netease');
    assert.equal(f.controller.getSnapshot().snapshot.musicAccount.provider, null);
    assert.equal(f.controller.getSnapshot().library.total, 0);
    await f.controller.platformAction('begin', 'qq');
    await f.controller.platformAction('poll', 'qq');
    deferred.resolve({ ok: true, value: { library: oldLibrary } });
    await pendingLibrary;
    assert.equal(f.controller.getSnapshot().snapshot.musicAccount.provider, 'qq');
    assert.equal(f.controller.getSnapshot().library.total, 0);
  } finally { f.dispose(); }
});


test('the old-data recovery button claims explicitly for the current account and refreshes the library', async () => {
  const accountRevision = 1;
  let claimed = false;
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/recover-legacy-music') {
      assert.deepEqual([payload.provider, payload.accountRevision], ['netease', accountRevision]);
      claimed = true;
    }
    return { ok: true, value: {
      snapshot: { ...snapshot(claimed ? 2 : 1), musicAccount: { provider: 'netease', revision: accountRevision } },
      platforms: { netease: { installed: true, account: { status: 'authorized' }, legacyRecoveryAvailable: !claimed } },
      library: { accountRevision, total: claimed ? 1 : 0, tracks: claimed ? [{ provider: 'netease', providerTrackId: '1', title: 'Recovered' }] : [] },
      ...(endpoint === 'fishfm/recover-legacy-music' ? { legacyRestored: true } : {}),
    } };
  });
  try {
    await f.controller.refresh();
    all(f.render()).find(n => n.type === 'button' && n.children.includes('电台设置')).props.onClick();
    const recoveryButton = () => all(f.render()).find(n => n.type === 'button' && n.children.includes('恢复旧版资料到当前账号'));
    assert.equal(claimed, false);
    assert.equal(recoveryButton().props.disabled, false);
    await recoveryButton().props.onClick();
    assert.equal(claimed, true);
    assert.equal(f.controller.getSnapshot().library.tracks[0].title, 'Recovered');
    assert.equal(recoveryButton(), undefined);
  } finally { f.dispose(); }
});

test('modular settings layout consolidates modes/preferences, toolbar menu, and persists/migrates cleanly', async () => {
  const storage = new Map();
  const make = () => fixture(async () => ({ ok: true, value: { snapshot: snapshot(1), platforms: { netease: { installed: true, account: { status: 'login_required' } } }, library: { total: 0, tracks: [] } } }), storage);
  const f = make();
  try {
    await f.controller.refresh();
    all(f.render()).find(n => n.type === 'button' && n.children.includes('电台设置')).props.onClick();
    const tiles = () => all(f.render()).filter(n => n.props['data-tile-id']);
    assert.deepEqual(tiles().map(n => n.props['data-tile-id']), ['modes', 'library', 'model', 'network', 'interface', 'widget']);
    assert.ok(tiles().every(n => n.props['data-size'] === 'compact'));
    assert.equal(all(f.render()).some(n => n.props.className === 'fm-fixed-tag'), false, 'non-interactive fixed-width badge is removed');

    // Merged modes tile hosts both mode presets and preference switches/rate slider.
    const modesTileNodes = all(tiles().find(n => n.props['data-tile-id'] === 'modes'));
    assert.ok(modesTileNodes.some(n => n.children.includes('听歌方式与偏好')));
    assert.ok(modesTileNodes.some(n => n.props['aria-label'] === 'DeepSeek 自主听歌'));
    assert.ok(modesTileNodes.some(n => n.props['aria-label'] === '新歌探索率'));

    // Single toggle expands all tiles then collapses them back.
    const expandAllBtn = () => all(f.render()).find(n => n.type === 'button' && (n.children.includes('全部展开') || n.children.includes('全部收起')));
    assert.ok(expandAllBtn().children.includes('全部展开'));
    expandAllBtn().props.onClick();
    assert.ok(tiles().every(n => n.props['data-size'] === 'standard'));
    assert.ok(expandAllBtn().children.includes('全部收起'));
    expandAllBtn().props.onClick();
    assert.ok(tiles().every(n => n.props['data-size'] === 'compact'));

    // Expand library & widen to span 2 columns; fixed-width tile clamps wide downgrade to standard
    all(f.render()).find(n => n.props['aria-label'] === '展开输入与连接').props.onClick({ stopPropagation() {} });
    assert.equal(tiles().find(n => n.props['data-tile-id'] === 'library').props['data-size'], 'standard');
    all(f.render()).find(n => n.type === 'button' && n.props.className?.includes('fm-tile-widen-btn') && n.children.includes('宽展')).props.onClick({ stopPropagation() {} });
    assert.equal(tiles().find(n => n.props['data-tile-id'] === 'library').props['data-size'], 'wide');

    // Legacy preferences tile migrates cleanly into modes without dropping order.
    f.controller.setSettingsLayout({ order: ['network', 'preferences', 'modes'], sizes: { modes: 'compact', preferences: 'standard', network: 'standard' } });
    assert.deepEqual([...f.controller.getSnapshot().settingsLayout.order], ['network', 'modes', 'library', 'model', 'interface', 'widget']);
    assert.equal(f.controller.getSnapshot().settingsLayout.sizes.modes, 'standard', 'legacy expanded preferences promotes merged modes tile');
    assert.equal(f.controller.getSnapshot().settingsLayout.sizes.network, 'standard');

    f.controller.setSettingsLayout({ order: ['network', 'modes'], sizes: { modes: 'wide', network: 'standard' } });
    assert.equal(f.controller.getSnapshot().settingsLayout.sizes.modes, 'standard', 'fixed-width form tiles clamp wide to standard');

    // Keyboard reorder on grip handle
    const grip = all(f.render()).find(n => n.props['data-tile-grip'] === 'modes');
    grip.props.onKeyDown({ key: 'ArrowUp', preventDefault() {} });
    assert.deepEqual([...f.controller.getSnapshot().settingsLayout.order].slice(0, 2), ['modes', 'network']);

    // Drag is scoped to tile header so body inputs/sliders are not hijacked,
    // and dragging forward onto the last card places it at the very end.
    assert.equal(tiles()[0].props.draggable, undefined);
    const tileHead = id => all(tiles().find(n => n.props['data-tile-id'] === id)).find(n => n.props.className === 'fm-tile-head');
    assert.equal(tileHead('modes').props.draggable, true);
    tileHead('modes').props.onDragStart({ target: { closest: () => null }, dataTransfer: { setData() {}, effectAllowed: '' } });
    const lastTile = () => tiles().at(-1);
    lastTile().props.onDragOver({ preventDefault() {}, dataTransfer: {} });
    assert.equal(lastTile().props['data-drop-target'], true);
    // Crossing into a child element inside the tile must not flicker off drop target.
    lastTile().props.onDragLeave({ currentTarget: { contains: () => true }, relatedTarget: {} });
    assert.equal(lastTile().props['data-drop-target'], true);
    lastTile().props.onDrop({ preventDefault() {}, dataTransfer: { getData: () => 'modes' } });
    assert.equal(f.controller.getSnapshot().settingsLayout.order.at(-1), 'modes');
    // Dragging backward onto the first card moves it to index 0.
    tileHead('modes').props.onDragStart({ target: { closest: () => null }, dataTransfer: { setData() {}, effectAllowed: '' } });
    tiles()[0].props.onDrop({ preventDefault() {}, dataTransfer: { getData: () => 'modes' } });
    assert.equal(f.controller.getSnapshot().settingsLayout.order[0], 'modes');

    // Open compact layout menu, toggle auto-fill masonry switch & verify persistence across client reload
    const layoutTrigger = () => all(f.render()).find(n => n.type === 'button' && n.props['aria-haspopup'] === 'menu' && n.children.includes('布局'));
    assert.equal(layoutTrigger().props['aria-expanded'], false);
    layoutTrigger().props.onClick();
    assert.equal(layoutTrigger().props['aria-expanded'], true);
    const autoFillBtn = () => all(f.render()).find(n => n.props.role === 'menuitemcheckbox' && n.children.includes('自动补齐空白'));
    assert.equal(autoFillBtn().props['aria-checked'], true);
    assert.equal(all(f.render()).find(n => n.props.className === 'fm-settings-board').props['data-auto-fill'], true);
    autoFillBtn().props.onClick();
    assert.equal(autoFillBtn().props['aria-checked'], false);
    assert.equal(all(f.render()).find(n => n.props.className === 'fm-settings-board').props['data-auto-fill'], false);

    // Persists across client reload and resets via layout menu
    const restored = make();
    try {
      assert.deepEqual([...restored.controller.getSnapshot().settingsLayout.order].slice(0, 2), ['modes', 'network']);
      assert.equal(restored.controller.getSnapshot().settingsLayout.sizes.network, 'standard');
      assert.equal(restored.controller.getSnapshot().settingsLayout.autoFill, false);
      all(restored.render()).find(n => n.type === 'button' && n.children.includes('电台设置')).props.onClick();
      all(restored.render()).find(n => n.type === 'button' && n.props['aria-haspopup'] === 'menu' && n.children.includes('布局')).props.onClick();
      all(restored.render()).find(n => n.props.role === 'menuitem' && n.children.includes('恢复默认布局')).props.onClick();
      assert.deepEqual([...restored.controller.getSnapshot().settingsLayout.order], ['modes', 'library', 'model', 'network', 'interface', 'widget']);
      assert.equal(restored.controller.getSnapshot().settingsLayout.sizes.network, 'compact');
      assert.equal(restored.controller.getSnapshot().settingsLayout.autoFill, true);
    } finally { restored.dispose(); }
  } finally { f.dispose(); }
});

test('motion polish avoids stacked first-open rises, hides narrow autofill, and snaps lyrics on tab re-entry', async () => {
  assert.match(css, /@keyframes fm-page-in \{ from\{opacity:0\} to\{opacity:1\} \}/);
  assert.match(css, /\.fm-companion-hero \{[^}]*animation:none;/);
  assert.match(css, /@container fishfm \(max-width:640px\) \{[^}]*\.fm-settings-toolbar \.fm-autofill-toggle \{ display:none; \}/);

  // Verify Lyrics scrolls instantly on tab re-entry (visible false -> true), smoothly on live line advance.
  const scrollCalls = [];
  const hooks = [];
  let cursor = 0;
  const pendingLayout = [];
  const reactStub = {
    createElement(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity) }; },
    useState(initial) {
      const idx = cursor++;
      if (!(idx in hooks)) hooks[idx] = typeof initial === 'function' ? initial() : initial;
      return [hooks[idx], next => { hooks[idx] = typeof next === 'function' ? next(hooks[idx]) : next; }];
    },
    useRef(initial) {
      const idx = cursor++;
      if (!(idx in hooks)) hooks[idx] = { current: initial };
      return hooks[idx];
    },
    useEffect() {},
    useLayoutEffect(fn) { pendingLayout.push(fn); },
    useSyncExternalStore(_sub, read) { return read(); },
  };
  const origDocument = globalThis.document;
  const origWindow = globalThis.window;
  globalThis.document = { hidden: false };
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  try {
    const src = readFileSync(new URL('../src/ui/client/lyrics.mjs', import.meta.url), 'utf8')
      .replace("import React from 'react';", '')
      .replace("import { h, minutes } from './shared.mjs';", 'const h = React.createElement; const minutes = ms => String(ms);')
      .replace(/import \{[^}]*\} from '\.\/presentation\.mjs';/, 'const canSeekPlayback = () => true; const lyricStreamPlan = () => ({ overflow: 0, streamMs: 600, pushDelayMs: 0, pushMs: 0 }); const LYRIC_VIEWPORT_INSET_PX = 10;')
      .replace(/export /g, '');
    const fn = new Function('React', `${src}\nreturn { Lyrics };`);
    const { Lyrics } = fn(reactStub);
    let positionMs = 1000;
    const progress = { subscribe: () => () => {}, read: () => positionMs };
    const track = { provider: 'netease', providerTrackId: '1', durationMs: 60000 };
    const snap = { current: { playInstanceId: 'p1', track } };
    const controller = { readLyrics: async () => ({ status: 'synced', lines: [] }), command: async () => {} };
    const viewportNode = {
      clientHeight: 200,
      querySelector: () => ({ offsetTop: 120 }),
      scrollTo: opts => scrollCalls.push(opts),
    };
    const renderLyrics = visible => {
      cursor = 0; pendingLayout.length = 0;
      const tree = Lyrics({ controller, snapshot: snap, connected: true, visible, progress, motion: 'full', transportPending: null });
      const scrollEl = all(tree).find(n => n.props.className === 'fm-lyrics-scroll');
      if (scrollEl?.props.ref && !scrollEl.props.ref.current) scrollEl.props.ref.current = viewportNode;
      const loadedIdx = hooks.findIndex(v => v === null);
      if (loadedIdx >= 0) hooks[loadedIdx] = { key: 'netease:1|', data: { status: 'synced', lines: [
        { id: '0', startMs: 0, text: 'line 0' }, { id: '1', startMs: 1000, text: 'line 1' }, { id: '2', startMs: 5000, text: 'line 2' },
      ] } };
      for (const effect of pendingLayout) effect();
      return tree;
    };
    renderLyrics(true); // initial mount seeds loaded state
    renderLyrics(true); // line 1 visible -> smooth
    assert.equal(scrollCalls.at(-1)?.behavior, 'smooth');
    positionMs = 5500;
    renderLyrics(true); // live advance to line 2 -> smooth
    assert.equal(scrollCalls.at(-1)?.behavior, 'smooth');
    const hidden = renderLyrics(false);
    assert.ok(!all(hidden).some(n => n.type?.name === 'LyricButtons'));
    renderLyrics(true); // return to listen tab -> instant
    assert.equal(scrollCalls.at(-1)?.behavior, 'instant');
    positionMs = 1500;
    renderLyrics(true); // subsequent change while visible -> smooth again
    assert.equal(scrollCalls.at(-1)?.behavior, 'smooth');
    const scroller = () => all(renderLyrics(true)).find(n => n.props.className === 'fm-lyrics-scroll');
    scroller().props.onWheel();
    viewportNode.scrollTop = 370;
    scroller().props.onScroll({ currentTarget: viewportNode });
    renderLyrics(false);
    viewportNode.scrollTop = 0;
    const restored = renderLyrics(true);
    assert.ok(all(restored).some(n => n.type?.name === 'LyricButtons'));
    assert.equal(viewportNode.scrollTop, 370);
  } finally {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  }
});
test('the panel root spans its host column so no white gutter appears beside the canvas', () => {
  const start = css.indexOf('.fishfm {');
  assert.ok(start > 0, 'the panel root rule must exist');
  const rule = css.slice(start, css.indexOf('}', start) + 1);
  assert.equal(rule.includes('max-width:1120px'), false, 'the legacy 1120px canvas cap must be gone');
  assert.match(rule, /width:100%;\s*max-width:none;\s*margin:0;/, 'the canvas fills the sidebar column');
  assert.match(rule, /background:var\(--fm-canvas\)/, 'the background keeps painting the full column');
  // 内容仍由内层 960px 容器居中；截断只留在内层，不回到根容器。
  assert.equal(css.includes('max-width:1120px'), false);
  assert.match(css, /\.fm-wrap \{ max-width:960px/);
});

test('discovery records label QQ platform sources instead of 来源未确认', async () => {
  const journal = {status: 'ready', items: [
    {key: 'qq:1', title: 'QQ similar', artist: 'A', evidence: [{kind: 'platform-source', value: 'qq_similar'}]},
    {key: 'qq:2', title: 'QQ daily', artist: 'B', evidence: [{kind: 'platform-source', value: 'qq_daily'}]},
    {key: 'qq:3', title: 'QQ fm', artist: 'C', evidence: [{kind: 'platform-source', value: 'qq_personal_fm'}]},
  ]};
  const persona = {generatedAt: 1, discoveryJournal: journal, policy: {dailyTokens: 4000, maxOutputTokens: 256},
    ledger: {today: {knownTokens: 0}, total: {knownTokens: 0}, remainingTokens: 4000, recent: []}};
  const f = fixture(async () => ({ok: true, value: {snapshot: snapshot(1), platforms: {}, persona}}));
  try {
    await f.controller.refresh();
    all(f.render()).find(n => n.type === 'nav').children.find(b => b.children.includes('发现记录')).props.onClick();
    const card = all(f.render()).find(n => n.type === 'details' && n.props.className?.includes('fm-discoveries-card'));
    assert.ok(card);
    const text = all(card).flatMap(n => n.children.filter(c => typeof c === 'string')).join(' ');
    assert.match(text, /QQ 音乐相似推荐/);
    assert.match(text, /QQ 音乐每日推荐/);
    assert.match(text, /QQ 音乐私人 FM/);
    assert.equal(text.includes('来源未确认'), false);
  } finally { f.dispose(); }
});

test('without a configured recommendation model, no_candidates points at 电台设置 instead of a re-find that cannot filter', async () => {
  const persona = {generatedAt: 1, discoveryJournal: {status: 'empty', items: []}, policy: {dailyTokens: 4000, maxOutputTokens: 256},
    ledger: {today: {knownTokens: 0}, total: {knownTokens: 0}, remainingTokens: 4000, recent: []}};
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/command') return {ok: false, error: {code: 'no_candidates', message: '还没有配置推荐模型，暂时无法从平台候选里筛出歌单。'}};
    return {ok: true, value: {snapshot: snapshot(1), platforms: {}, persona, insights: {recommendationMode: 'filtered'}}};
  });
  try {
    await f.controller.refresh();
    await f.controller.command('next');
    assert.equal(f.controller.getSnapshot().errorCode, 'no_candidates');
    const buttons = all(f.render()).filter(n => n.type === 'button');
    const guidance = buttons.find(b => b.children.includes('去电台设置选择模型'));
    assert.ok(guidance, '缺少模型时提示必须指向电台设置');
    assert.equal(buttons.some(b => b.children.includes('重新找歌')), false, 'the invalid re-find action is not offered');
    guidance.props.onClick();
    const nav = all(f.render()).find(n => n.type === 'nav');
    assert.equal(nav.children.find(b => b.children.includes('电台设置')).props['aria-pressed'], true);
  } finally { f.dispose(); }
});

test('QQ account refreshing status and pending recommendation notice label QQ 音乐 instead of 网易云', async () => {
  const deferred = Promise.withResolvers();
  const persona = {
    generatedAt: 1,
    recommendationPipeline: { pipeline: 'platform-filter', refreshing: true, referenceCount: 19, tracks: [] },
    policy: { dailyTokens: 4000, maxOutputTokens: 256 },
    ledger: { today: { knownTokens: 0 }, total: { knownTokens: 0 }, remainingTokens: 4000, recent: [] },
  };
  const f = fixture(async (_channel, endpoint) => {
    if (endpoint === 'fishfm/persona-recommendations') return deferred.promise;
    return {
      ok: true,
      value: {
        snapshot: { ...snapshot(1), musicAccount: { provider: 'qq', revision: 1 }, playbackSource: { provider: 'qq', revision: 1 } },
        platforms: { qq: { installed: true, account: { status: 'authorized' } } },
        persona,
        summaryModels: [{ provider: 'p', model: 'm', label: 'M' }],
        features: { personaSummary: true },
      },
    };
  });
  try {
    await f.controller.refresh();
    const text = all(f.render()).flatMap(n => n.children.filter(c => typeof c === 'string')).join(' ');
    assert.match(text, /正在QQ 音乐寻找新歌，现有歌曲仍可点播。/);
    assert.equal(text.includes('正在网易云寻找新歌'), false);
    const pending = f.controller.personaAction('recommendations', { provider: 'p', model: 'm' });
    assert.equal(f.controller.getSnapshot().summaryNotice, '正在从QQ 音乐找歌，再挑一批…');
    deferred.resolve({ ok: true, value: { persona, summaryResult: { cached: true } } });
    await pending;
  } finally { f.dispose(); }
});

test('seek timeline holds the submitted target without snapping back to the old position while seek is in flight', async () => {
  const seekReply = Promise.withResolvers();
  const current = {
    ...snapshot(1),
    status: 'playing',
    paused: false,
    playbackCapabilities: { seek: true },
    current: { playInstanceId: 'smooth-1', positionMs: 20_000, track: { provider: 'qq', providerTrackId: '1', durationMs: 200_000 } },
  };
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/command' && payload.type === 'seek') return seekReply.promise;
    return state(current);
  });
  const render = () => all(f.render());
  const bar = () => render().find(node => node.props.className === 'fm-seek').props;
  const dockTime = () => render().find(node => node.props.className === 'fm-dock-timeline').children[0].children.join('');
  const pointer = {
    pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 120, preventDefault() {},
    currentTarget: { setPointerCapture() {}, matches: () => false, getBoundingClientRect: () => ({ left: 20, width: 200 }) },
  };
  try {
    await f.controller.refresh();
    bar().onPointerDown(pointer);
    assert.equal(bar().style['--fm-seek-ratio'], '0.5');
    assert.equal(dockTime(), '1:40');
    bar().onPointerUp(pointer);
    // While seek RPC is still in-flight, display position stays at 1:40 (50%) instead of snapping back to 0:20!
    assert.equal(bar()['data-dragging'], false);
    assert.equal(bar()['data-seeking'], true);
    assert.equal(bar().style['--fm-seek-ratio'], '0.5');
    assert.equal(dockTime(), '1:40');
    seekReply.resolve(state({ ...current, revision: 2, current: { ...current.current, positionMs: 100_000 } }));
    await tick();
    assert.equal(bar()['data-seeking'], false);
    assert.equal(dockTime(), '1:40');
  } finally { f.dispose(); }
});

test('the approved pool mounts only visible picks and resets expansion on account change', async () => {
  let accountRevision = 1, revision = 0;
  const commands = [];
  const f = fixture(async (_channel, endpoint, payload) => {
    if (endpoint === 'fishfm/command') commands.push(payload);
    const tracks = Array.from({ length: 100 }, (_, i) => ({
      provider: 'netease', providerTrackId: String(i + 1), title: `Pool ${accountRevision} song ${i + 1}`, artist: 'Singer',
    }));
    return { ok: true, value: {
      snapshot: { ...snapshot(++revision), musicAccount: { provider: 'netease', revision: accountRevision } },
      library: { total: 1, tracks: [], accountRevision },
      persona: { policy: {}, ledger: { today: {}, total: {} }, recommendationPipeline: { pipeline: 'platform-filter',
        referenceCount: 1, playbackPool: { total: tracks.length, available: tracks.length, tracks } } },
    } };
  });
  const rows = () => all(f.render()).filter(n => n.props.className === 'fm-pick');
  const more = () => all(f.render()).find(n => n.type === 'details' && n.props.className?.includes('fm-all-picks'));
  const toggle = open => more().props.onToggle({ currentTarget: { open } });
  try {
    await f.controller.refresh();
    assert.equal(rows().length, 3);
    assert.equal(more().children[0].type, 'summary');
    assert.ok(more().children[0].children.includes('查看其余 97 首'));
    toggle(true);
    const expanded = rows();
    assert.equal(expanded.length, 100);
    assert.equal(expanded[3].children[0].children[0], 4);
    const play = expanded[99].props.onClick();
    assert.ok(rows().every(row => row.props.disabled));
    await play;
    assert.equal(commands.length, 1);
    assert.equal(commands[0].type, 'requestTrack');
    assert.equal(commands[0].track.providerTrackId, '100');
    assert.equal(rows().length, 100);
    toggle(false);
    assert.equal(rows().length, 3);
    toggle(true);
    accountRevision++;
    await f.controller.refresh();
    await f.controller.refresh();
    assert.equal(rows().length, 3);
    assert.equal(rows()[0].props['aria-label'], '播放 Pool 2 song 1 · Singer');
  } finally { f.dispose(); }
});
