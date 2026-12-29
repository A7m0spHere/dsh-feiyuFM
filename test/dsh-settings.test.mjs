import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CoreBridge } from '../src/dsh-adapter.mjs';
import { createSettingsHandler, registerSettingsApi } from '../src/ui/dsh-settings.mjs';

test('minimal polls revalidate the library without delaying playback or duplicating an independent read', async () => {
  const calls = [];
  let revision = 'current';
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message.type);
    if (message.type === 'snapshot') return { snapshot: { revision: 1 }, libraryRevision: revision };
    if (message.type === 'platforms') return { platforms: {} };
    if (message.type === 'library') return { library: { total: 1, revision } };
    throw Error('unexpected request');
  } });
  const read = async options => {
    calls.length = 0;
    return (await api('fishfm/state', { minimal: true, ...options })).value;
  };
  const first = await read({});
  assert.deepEqual(calls, ['snapshot', 'platforms', 'library']);
  const knownLibrary = first.library.revision;
  const unchanged = await read({ knownLibrary });
  assert.deepEqual(calls, ['snapshot', 'platforms']);
  assert.equal(unchanged.library, undefined);
  assert.equal(unchanged.libraryPending, undefined);
  revision = 'changed';
  const changed = await read({ knownLibrary });
  assert.equal(changed.libraryPending, true);
  assert.equal(changed.libraryRevision, 'changed');
  assert.deepEqual(calls, ['snapshot', 'platforms']);
  const inFlight = await read({ libraryInFlight: true });
  assert.equal(inFlight.libraryPending, undefined);
  assert.equal(inFlight.libraryRevision, 'changed');
  assert.deepEqual(calls, ['snapshot', 'platforms']);
  revision = undefined; // A replacement Core may not know the optimization.
  assert.equal((await read({ libraryInFlight: true })).libraryRevision, null);
  assert.equal((await read({ knownLibrary })).libraryPending, true);
  assert.equal((await read({})).library.total, 1);
  assert.deepEqual(calls, ['snapshot', 'platforms', 'library']);
});

test('network proxy settings use an independent authenticated read and validated revisioned write', async () => {
  const calls = [];
  const current = { version: 1, revision: 2, mode: 'proxy', url: 'http://127.0.0.1:7897' };
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message); return { networkProxy: current };
  } });
  const read = await api('fishfm/network-proxy', {});
  assert.equal(read.ok, true);
  assert.deepEqual(read.value.networkProxy, current);
  assert.deepEqual(calls[0], { type: 'network-proxy' });
  const saved = await api('fishfm/network-proxy', { mode: 'proxy', url: current.url, expectedRevision: 1, extra: 'discarded' });
  assert.equal(saved.ok, true);
  assert.deepEqual(calls[1], { type: 'network-proxy', value: { mode: 'proxy', url: current.url }, expectedRevision: 1 });
  const before = calls.length;
  const invalid = await api('fishfm/network-proxy', { mode: 'proxy', url: 'http://private:secret@localhost:7897', expectedRevision: 1 });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'invalid_network_proxy');
  assert.equal(calls.length, before);
  assert.equal(JSON.stringify(invalid).includes('secret'), false);
});

for (const minimal of [true, false]) test(`a hanging library cannot delay usable login state (minimal=${minimal})`, async () => {
  let completed = false, librarySignal;
  const api = createSettingsHandler({ async start() {}, async request(message, options) {
    if (message.type === 'library') { librarySignal = options.signal; return new Promise(() => {}); }
    return { snapshot: { revision: 1 }, platforms: { netease: { installed: true } }, insights: {}, persona: {} };
  } });
  const pending = api('fishfm/state', { minimal }).then(result => { completed = true; return result; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completed, true, 'snapshot/platforms are ready; a library that ignores cancellation must not hold the response');
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.value.platforms.netease.installed, true);
  assert.equal(result.value.libraryPending, true);
  assert.equal(Object.hasOwn(result.value, 'libraryError'), false, 'pending is not a failed library');
  assert.equal(librarySignal.aborted, true, 'do not leave an abandoned Core read in the pending map');
});

for (const failed of ['platforms', 'library']) test(`initial state keeps snapshot when ${failed} fails`, async () => {
  const diagnostics = [];
  const api = createSettingsHandler({ _log(entry) { diagnostics.push(entry); }, async start() {}, async request(message) {
    if (message.type === failed) throw Object.assign(new Error('PRIVATE cookie=MUSIC_U_SECRET'), { code: 'read_failed' });
    return { snapshot: { revision: 1 }, platforms: { netease: { installed: true } }, library: { total: 0, tracks: [] } };
  } });
  const result = await api('fishfm/state', { minimal: true });
  assert.equal(result.ok, true);
  assert.equal(result.value.snapshot.revision, 1);
  assert.match(result.value[failed === 'platforms' ? 'platformError' : 'libraryError'], /read_failed/);
  if (failed === 'library') assert.equal(result.value.platforms.netease.installed, true);
  assert.ok(diagnostics.some(e => e.phase === failed && e.code === 'read_failed' && e.durationMs >= 0));
  assert.doesNotMatch(JSON.stringify({ result, diagnostics }), /PRIVATE|MUSIC_U_SECRET/);
});

test('initial snapshot failure stays an explicit failure with a safe stage diagnostic', async () => {
  const diagnostics = [];
  const api = createSettingsHandler({ _log(e) { diagnostics.push(e); }, async start() {}, async request(m) {
    if (m.type === 'snapshot') throw Object.assign(new Error('snapshot failed'), { code: 'core_request_timeout' });
    return { platforms: {}, library: {} };
  } });
  const result = await api('fishfm/state', { minimal: true });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'core_request_timeout');
  assert.ok(diagnostics.some(e => e.phase === 'snapshot' && e.status === 'error'));
});

test('transport timing correlation preserves the server command id and rejects unsafe metadata', async () => {
  const sent = [];
  const api = createSettingsHandler({ async start() {}, async command(command) { sent.push(command); return { snapshot: {}, timing: { traceId: command.traceId } }; } });
  const traced = await api('fishfm/command', { type: 'next', traceId: 'ui-safe.1' });
  assert.equal(traced.value.timing.traceId, 'ui-safe.1');
  assert.equal(sent[0].traceId, 'ui-safe.1');
  assert.notEqual(sent[0].commandId, sent[0].traceId, 'diagnostics must not change command idempotency');
  await api('fishfm/command', { type: 'next', traceId: 'https://example.invalid/private?token=secret' });
  assert.equal(Object.hasOwn(sent[1], 'traceId'), false);
  await api('fishfm/command', { type: 'setListening', value: false, traceId: 'ui-safe.2' });
  assert.equal(Object.hasOwn(sent[2], 'traceId'), false);
});

test('playback-only state reads return an authoritative snapshot without querying library, persona or models', async () => {
  const calls = [];
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message.type);
    return { snapshot: { revision: 9, paused: true, status: 'paused' }, private: 'not for UI' };
  } }, { current: { warm() { throw new Error('playback polling must not warm models'); } } });
  const result = await api('fishfm/state', { playbackOnly: true });
  assert.deepEqual(calls, ['snapshot']);
  assert.deepEqual(result, { ok: true, value: { snapshot: { revision: 9, paused: true, status: 'paused' } } });
});

test('minimal state reads only playback data, never builds the profile and never warms models', async () => {
  const calls = [];
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message.type);
    if (message.type === 'snapshot') return { snapshot: { revision: 4, paused: false, status: 'playing' } };
    if (message.type === 'platforms') return { platforms: { netease: { installed: true } } };
    if (message.type === 'library') return { library: { total: 3, tracks: [] } };
    return { insights: { secret: true }, persona: { secret: true } };
  } }, { current: { warm() { throw new Error('the first console frame must not warm models'); } } });
  const result = await api('fishfm/state', { minimal: true, library: { query: '', offset: 0, limit: 12 } });
  assert.deepEqual(calls, ['snapshot', 'platforms', 'library']);
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.value).sort(), ['features', 'library', 'platforms', 'snapshot']);
  assert.equal(result.value.features.personaSummary, true);
  assert.equal(result.value.snapshot.revision, 4);
});

test('profile RPC loads insights and persona on demand and exposes the model routes', async () => {
  const calls = [];
  let warmed = 0;
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message.type);
    if (message.type === 'insights') return { insights: { recommendationMode: 'filtered' } };
    if (message.type === 'persona') return { persona: { generatedAt: 1, policy: { dailyTokens: 10 } } };
    throw new Error('unexpected core request ' + message.type);
  } }, { current: { warm() { warmed++; }, peekModels() { return [{ provider: 'p', model: 'm' }]; } } });
  const result = await api('fishfm/profile', {});
  assert.deepEqual(calls, ['insights', 'persona']);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.insights, { recommendationMode: 'filtered' });
  assert.equal(result.value.persona.generatedAt, 1);
  assert.deepEqual(result.value.summaryModels, [{ provider: 'p', model: 'm' }]);
  assert.equal(result.value.features.personaSummary, true);
  assert.equal(warmed, 1);
});

test('a full state read stays compatible and still carries insights and persona', async () => {
  const calls = [];
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message.type);
    if (message.type === 'snapshot') return { snapshot: { revision: 1 } };
    if (message.type === 'platforms') return { platforms: {} };
    if (message.type === 'library') return { library: { total: 0 } };
    if (message.type === 'insights') return { insights: { recommendationMode: 'filtered' } };
    if (message.type === 'persona') return { persona: { generatedAt: 2 } };
    throw new Error('unexpected core request ' + message.type);
  } });
  const result = await api('fishfm/state', {});
  assert.deepEqual(calls.sort(), ['insights', 'library', 'persona', 'platforms', 'snapshot']);
  assert.equal(result.value.insights.recommendationMode, 'filtered');
  assert.equal(result.value.persona.generatedAt, 2);
});

test('logout RPC exposes cleanup status without swallowing failure or disclosing backend details', async () => {
  const api = createSettingsHandler({ async start() {}, async request() {
    throw Object.assign(new Error('账号已退出，但本机凭据清理失败'), { code: 'credential_cleanup_failed', retryable: true,
      details: { cleanupPending: true, sessionDisabled: true, secret: 'private' } });
  } });
  const result = await api('fishfm/logout', { provider: 'netease' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'credential_cleanup_failed');
  assert.deepEqual(result.error.details, { cleanupPending: true, sessionDisabled: true });
});

test('authenticated point play strips resource and credential fields and validates the track before forwarding', async () => {
  let sent;
  const api = createSettingsHandler({ async start() {}, async command(command) { sent = command; return { snapshot: {} }; } });
  const result = await api('fishfm/command', { type: 'requestTrack', track: {
    provider: 'netease', providerTrackId: '42', title: 'Song', artist: 'Artist', durationMs: 180000,
    handle: 'https://example.invalid/audio', cookie: 'secret',
  } });
  assert.equal(result.ok, true);
  assert.deepEqual(sent.track, { provider: 'netease', providerTrackId: '42', title: 'Song', artist: 'Artist', durationMs: 180000 });
  sent = null;
  assert.equal((await api('fishfm/command', { type: 'requestTrack', track: { provider: 'other', providerTrackId: '42' } })).error.code, 'invalid_command');
  assert.equal(sent, null);
});

test('settings RPC persists changes through Core restart and preserves pause', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fishfm-ui-'));
  const makeBridge = () => new CoreBridge({ spawnCore: () => spawn(process.execPath,
    [resolve('bin/fishfm-core.mjs'), '--db', join(dir, 'music.sqlite'), '--playback', 'fake'],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }) });
  let bridge = makeBridge();
  try {
    const api = createSettingsHandler(bridge);
    assert.equal((await api('fishfm/state')).value.snapshot.paused, true);
    // 模式是开始听歌的快捷操作：空曲库时启动失败必须如实报 no_candidates，
    // 但模式设置本身已经保存（listening/strategy/恢复声音）。
    const modeResult = await api('fishfm/command', { type: 'setMode', value: 'focus' });
    assert.equal(modeResult.ok, false);
    assert.equal(modeResult.error.code, 'no_candidates');
    for (const [type, value] of [['setVolume', .63], ['setHumanPlayback', false], ['setDiscoveryRate', .37]]) {
      const result = await api('fishfm/command', { type, value });
      assert.equal(result.ok, true);
    }
    assert.equal((await api('fishfm/command', { type: 'setVolume', value: 0, previousVolume: .71 })).ok, true);
    // Pause remains a separate user action.
    assert.equal((await api('fishfm/command', { type: 'pause' })).value.snapshot.paused, true);
    const expression=await api('fishfm/expression-style',{style:'concise',expectedRevision:0});
    assert.equal(expression.ok,true);assert.equal(expression.value.expression.style,'concise');
    await bridge.stop();
    bridge = makeBridge();
    const restored = await createSettingsHandler(bridge)('fishfm/state');
    assert.equal(restored.value.snapshot.settings.discoveryRate, .37);
    assert.equal(restored.value.snapshot.settings.humanPlayback, false);
    assert.equal(restored.value.snapshot.settings.volume, .71);
    assert.equal(restored.value.snapshot.settings.strategy, 'focus');
    assert.equal(restored.value.snapshot.paused, true);
    assert.equal(restored.value.insights.expression.style,'concise');
    assert.equal(restored.value.insights.expression.revision,1);
  } finally { await bridge.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test('settings RPC rejects arbitrary commands and malformed values before starting Core', async () => {
  const api = createSettingsHandler({ start() { assert.fail('invalid requests cannot reach Core'); } });
  for (const payload of [null, { type: 'shutdown' }, { type: 'requestTrack' }, { type: 'setListening', value: 'true' },
    { type: 'setDiscoveryRate', value: NaN }, { type: 'setDiscoveryRate', value: Infinity },
    { type: 'setDiscoveryRate', value: 1.1 }, { type: 'setMode', value: 'surprise' }]) {
    assert.equal((await api('fishfm/command', payload)).error.code, 'invalid_command');
  }
  assert.equal((await api('fishfm/shutdown', {})).error.code, 'not_found');
});

test('settings API only intercepts its authenticated endpoints and is removed on unload', () => {
  let active = false, dispose;
  registerSettingsApi({ effect(fn) { dispose = fn(); }, connection: { rpc: {
    intercept(channel, matches) {
      assert.equal(channel, '/api');
      assert.equal(matches('fishfm/state'), true);
      assert.equal(matches('fishfm/profile'), true);
      assert.equal(matches('fishfm/command'), true);
      assert.equal(matches('session/create'), false);
      active = true;
      return () => { active = false; };
    },
  } } }, {});
  assert.equal(active, true); dispose(); assert.equal(active, false);
});

test('desktop exact routes coexist with the Gateway and validate RPC envelopes before changing Core', async () => {
  const routes = new Map();
  let dispose, calls = 0;
  const bridge = {
    async start() {},
    async command(command) { calls++; return { snapshot: { paused: command.type === 'pause' } }; },
  };
  registerSettingsApi({
    effect(fn) { dispose = fn(); },
    connection: {
      rpc: { intercept() { assert.fail('the shared Gateway interceptor must remain untouched'); } },
      fetch: { register(route) {
        assert.deepEqual(route.methods, ['POST']);
        assert.equal(route.requestBody, 'buffered');
        routes.set(route.path, route);
        return () => routes.delete(route.path);
      } },
    },
  }, bridge);
  assert.equal(routes.size, 22);
  assert.equal(routes.has('/api/fishfm/lyrics'), true);
  assert.equal(routes.has('/api/fishfm/network-proxy'), true);
  assert.equal(routes.has('/api/fishfm/recover-legacy-music'), true);
  assert.equal(routes.has('/api/session/create'), false);
  const path = '/api/fishfm/command';
  const request = body => new Request(`http://localhost${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const valid = { type: 'client-request', rpcId: 'desktop-1', method: 'fishfm/command', payload: { type: 'pause' } };
  const response = await routes.get(path).fetch(request(valid));
  assert.deepEqual(await response.json(), { type: 'server-response', rpcId: 'desktop-1', result: { ok: true, value: { snapshot: { paused: true } } } });
  assert.equal(calls, 1);
  for (const body of [{ ...valid, method: 'session/create' }, { ...valid, type: 'server-response' }, { ...valid, rpcId: 1 }, null]) {
    const invalid = await routes.get(path).fetch(request(body));
    assert.equal((await invalid.json()).result.error.code, 'gateway/bad-request');
  }
  assert.equal(calls, 1, 'invalid envelopes cannot issue commands');
  assert.equal((await routes.get(path).fetch(new Request(`http://localhost${path}`, { method: 'POST', body: '{}' }))).status, 415);
  assert.equal((await routes.get(path).fetch(new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }))).status, 400);
  dispose();
  assert.equal(routes.size, 0);
});

test('persona endpoints validate their values and the summary honours the stored output cap', async () => {
  const sent = [];
  const persona = { policy: { maxOutputTokens: 96 } };
  const bridge = {
    async start() {},
    async request(message) {
      sent.push(message);
      if (message.type === 'persona') return { persona };
      if (message.type === 'persona-budget' || message.type === 'persona-output' || message.type === 'persona-automatic') return {};
      if (message.type === 'snapshot') return { snapshot: { paused: true } };
      if (message.type === 'platforms') return { platforms: {} };
      if (message.type === 'library') return { library: { total: 0 } };
      if (message.type === 'insights') return { insights: null };
      assert.fail(`unexpected core request ${message.type}`);
    },
  };
  const summarized = [];
  const service = { current: { summarize: async (route, options) => { summarized.push({ route, options }); return { cached: false }; } } };
  const api = createSettingsHandler(bridge, service);

  assert.equal((await api('fishfm/persona-budget', { value: 1.5 })).error.code, 'invalid_budget');
  assert.equal((await api('fishfm/persona-output', { value: 32 })).error.code, 'invalid_output');
  assert.equal((await api('fishfm/persona-output', { value: 4097 })).error.code, 'invalid_output');
  assert.equal((await api('fishfm/persona-automatic', { value: 'on' })).error.code, 'invalid_automatic');
  assert.deepEqual(sent, [], 'a rejected value never reaches Core');

  // Every write is followed by a full read, so assert on the writes only.
  const writes = () => sent.filter(m => ['persona-budget', 'persona-output', 'persona-automatic'].includes(m.type));
  assert.equal((await api('fishfm/persona-automatic', { value: true })).ok, true);
  assert.deepEqual(writes(), [{ type: 'persona-automatic', value: true }]);
  assert.equal((await api('fishfm/persona-output', { value: 96 })).ok, true);
  assert.deepEqual(writes(), [{ type: 'persona-automatic', value: true }, { type: 'persona-output', value: 96 }]);

  // The cap is read from Core, not accepted from the browser.
  assert.equal((await api('fishfm/persona-summary', { provider: 'p', model: 'm', maxOutputTokens: 4096 })).ok, true);
  assert.deepEqual(summarized, [{ route: { provider: 'p', model: 'm' }, options: { signal: undefined, maxOutputTokens: 96 } }]);
});

test('a persona endpoint with no model service refuses before Core reserves anything', async () => {
  const sent = [];
  const api = createSettingsHandler({ async start() {}, async request(message) { sent.push(message); return { persona: { policy: {} } }; } }, { current: null });
  assert.equal((await api('fishfm/persona-summary', { provider: 'p', model: 'm' })).error.code, 'model_unavailable');
  assert.deepEqual(sent, [], 'a missing model service is refused before Core is even asked for the profile');
});

test('import errors retain source and stage details while removing session material', async () => {
  const bridge = {
    async start() {},
    async request(message) {
      if (message.type === 'import-platform') {
        const error = new Error('网易云近期记录请求失败（HTTP 503），MUSIC_U=never-return-this');
        error.code = 'provider_failure';
        error.retryable = true;
        error.details = { attempts: [{ source: 'recent', count: 0, ok: false, code: 'provider_failure',
          stage: 'user_record', httpStatus: 503, reason: 'request rejected MUSIC_U=never-return-this', stages: [] }] };
        throw error;
      }
      assert.fail(`unexpected core request ${message.type}`);
    },
  };
  const result = await createSettingsHandler(bridge)('fishfm/import', { provider: 'netease' });
  assert.equal(result.ok, false);
  assert.equal(result.error.details.attempts[0].stage, 'user_record');
  assert.equal(result.error.details.attempts[0].httpStatus, 503);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('never-return-this'), false);
  assert.equal(serialized.includes('MUSIC_U='), false);
});

test('model gate RPC retains retry timing but drops arbitrary error metadata',async()=>{
 const api=createSettingsHandler({async start(){},async request(){throw Object.assign(new Error('稍后再试'),{
  code:'summary_cooldown',details:{retryAt:901000,serverNow:1000,retryAfterMs:900000,remainingAttempts:11,dailyAttempts:12,
   resetAt:90000000,token:'secret',retryable:true,provider:'private'}});}});
 const result=await api('fishfm/state',{});
 assert.equal(result.error.code,'summary_cooldown');
 assert.deepEqual(result.error.details,{retryAt:901000,serverNow:1000,retryAfterMs:900000,remainingAttempts:11,dailyAttempts:12,resetAt:90000000});
});


test('library RPC and state polling forward only bounded-query fields through the authenticated bridge', async () => {
  const calls = [];
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message);
    return { library: { total: 400, matched: 1, tracks: [] }, snapshot: {}, platforms: {} };
  } });
  const query = { query: '末页', offset: 12, limit: 12 };
  assert.equal((await api('fishfm/library', { ...query, type: 'shutdown', sql: 'DROP TABLE tracks' })).ok, true);
  assert.deepEqual(calls.at(-1), { type: 'library', ...query });
  calls.length = 0;
  await api('fishfm/state', { library: query });
  assert.deepEqual(calls.find(row => row.type === 'library'), { type: 'library', ...query });
});


test('QQ QR and source RPC use authenticated provider-scoped messages and validate inputs', async () => {
  const calls = [];
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message);
    if (message.type === 'login') return { login: { key: 'sealed-qr', qrImage: 'data:image/png;base64,AAAA' } };
    if (message.type === 'playback-source') return { playbackSource: { version: 1, revision: 1, provider: 'qq' } };
    return { snapshot: { revision: 1 }, platforms: { qq: { installed: true } }, insights: {}, persona: {}, library: { total: 0, tracks: [] } };
  } });
  const qr = await api('fishfm/login-start', { provider: 'qq' });
  assert.equal(qr.ok, true);
  assert.equal(qr.value.login.provider, 'qq');
  assert.equal(calls.find(call => call.type === 'login').provider, 'qq');
  const saved = await api('fishfm/playback-source', { provider: 'qq', expectedRevision: 0 });
  assert.equal(saved.value.playbackSource.provider, 'qq');
  const count = calls.length;
  assert.equal((await api('fishfm/playback-source', { provider: 'invalid', expectedRevision: 0 })).ok, false);
  assert.equal((await api('fishfm/login-start', { provider: 'invalid' })).ok, false);
  assert.equal(calls.length, count);
});


test('stored QQ login verification retries through the existing authenticated poll endpoint', async () => {
  const calls = [];
  const api = createSettingsHandler({ async start() {}, async request(message) {
    calls.push(message);
    if (message.type === 'login') return { status: 'authorized', login: { accountId: 'a' } };
    return { snapshot: { revision: 1 }, platforms: {}, insights: {}, persona: {}, library: { total: 0, tracks: [] } };
  } });
  const response = await api('fishfm/login-poll', { provider: 'qq', restore: true });
  assert.equal(response.ok, true);
  assert.equal(calls.find(call => call.type === 'login').step, 'restore');
  assert.equal(response.value.login.status, 'authorized');
});

test('discovery-refresh RPC validates seedTrack, strips untrusted fields and skips background filter when rejected', async () => {
  const calls = [];
  let filterRuns = 0;
  let discoveryReply = { state: 'refreshing', reason: null };
  const api = createSettingsHandler({
    async start() {},
    async request(message) {
      calls.push(message);
      if (message.type === 'discovery') return { discovery: discoveryReply };
      return { snapshot: { revision: 1 }, platforms: {}, insights: {}, persona: {}, library: { total: 0, tracks: [] } };
    },
  }, { discoveryFilterRun() { filterRuns += 1; } });

  const invalid = await api('fishfm/discovery-refresh', { provider: 'netease', seedTrack: { provider: 'invalid', providerTrackId: '' } });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'invalid_command');
  assert.equal(calls.length, 0);

  const ok = await api('fishfm/discovery-refresh', {
    provider: 'netease',
    seedTrack: { provider: 'netease', providerTrackId: '777', title: '絮雪', artist: 'COP', url: 'https://evil.example/a.mp3', cookie: 'secret' },
  });
  assert.equal(ok.ok, true);
  const discoveryReq = calls.find(call => call.type === 'discovery');
  assert.equal(discoveryReq.seedTrack.providerTrackId, '777');
  assert.equal(discoveryReq.seedTrack.url, undefined);
  assert.equal(discoveryReq.seedTrack.cookie, undefined);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(filterRuns, 1);

  discoveryReply = { state: 'ready', reason: 'refresh-budget' };
  const throttled = await api('fishfm/discovery-refresh', {
    provider: 'netease',
    seedTrack: { provider: 'netease', providerTrackId: '777', title: '絮雪' },
  });
  assert.equal(throttled.ok, true);
  assert.equal(throttled.value.discovery.reason, 'refresh-budget');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(filterRuns, 1, 'throttled seed refresh must not kick another background filter run');
});
