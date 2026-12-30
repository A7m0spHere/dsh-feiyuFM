import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { readFile, access } from 'node:fs/promises';
import { MediaDownloads } from '../src/playback/media-download.mjs';
import { PlaybackService } from '../src/playback/service.mjs';
import { createNetworkClient } from '../src/network.mjs';

const fixture = Buffer.from('synthetic fixture; no decoder or audio device');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function serverFor(t) {
  const requests = [], held = [];
  const server = createServer((request, response) => {
    const path = request.url.split('?')[0]; requests.push({ path, headers: request.headers });
    if (path === '/redirect') { response.writeHead(302, { location: '/ok.mp3', 'set-cookie': 'private-cookie=secret' }); response.end(); }
    else if (path === '/auth') { response.writeHead(401, { 'www-authenticate': 'Basic realm="fixture"' }); response.end(); }
    else if (path === '/large') { response.writeHead(200, { 'content-length': 65 * 1024 * 1024 }); response.end(); }
    else if (path === '/empty') { response.writeHead(200, { 'content-length': 0 }); response.end(); }
    else if (path === '/bad-redirect') { response.writeHead(302, { location: 'file:///private-file.wav' }); response.end(); }
    else if (path === '/loop') { response.writeHead(302, { location: '/loop' }); response.end(); }
    else if (path === '/truncated') { response.writeHead(200, { 'content-length': fixture.length * 2 }); response.write(fixture); setTimeout(() => response.destroy(), 20); }
    else if (path === '/stall') { response.writeHead(200); response.write(fixture); held.push(response); }
    else if (path === '/headers') { held.push(response); }
    else if (path === '/chunked-large') {
      response.writeHead(200);
      const chunk = Buffer.alloc(1024 * 1024); let count = 0;
      const send = () => { while (count++ < 65) if (!response.write(chunk)) { response.once('drain', send); return; } response.end(); };
      send();
    } else { response.writeHead(200, { 'content-length': fixture.length }); response.end(fixture); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { for (const response of held) response.destroy(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { origin: `http://127.0.0.1:${server.address().port}`, requests };
}
const absent = async path => { await assert.rejects(access(path)); };
async function until(predicate) { const end = Date.now() + 4000; while (!predicate()) { if (Date.now() > end) throw new Error('condition timed out'); await delay(10); } }

test('media staging follows current explicit proxy settings and still cancels proxy downloads', async t => {
  const target = await serverFor(t), logs = [];
  let proxyCalls = 0;
  const proxy = createServer((request, response) => {
    proxyCalls++;
    response.writeHead(200, { 'content-length': fixture.length });
    if (request.url.endsWith('/stall')) { response.write(fixture.subarray(0, 1)); return; }
    response.end(fixture);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(async () => { proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)); });
  const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
  let settings = { mode: 'proxy', url: proxyUrl };
  const network = createNetworkClient({ getSettings: () => settings });
  const media = new MediaDownloads({ network, onLog: entry => logs.push(entry) });
  t.after(() => media.close());
  const proxied = await media.stage(`${target.origin}/ok.mp3`, { timeoutMs: 4000 });
  assert.deepEqual(await readFile(proxied.handle), fixture);
  await proxied.release();
  assert.equal(proxyCalls, 1);
  assert.equal(target.requests.length, 0);
  settings = { mode: 'direct', url: proxyUrl };
  const direct = await media.stage(`${target.origin}/ok.mp3`, { timeoutMs: 4000 });
  await direct.release();
  assert.equal(target.requests.length, 1);
  assert.equal(proxyCalls, 1);
  settings = { mode: 'proxy', url: proxyUrl };
  const controller = new AbortController();
  const pending = media.stage(`${target.origin}/stall`, { signal: controller.signal, timeoutMs: 4000 });
  const cancelled = assert.rejects(pending, { code: 'cancelled' });
  await until(() => proxyCalls === 2); controller.abort(); await cancelled;
  assert.equal(media.entries.size, 0);
  assert.equal(JSON.stringify(logs).includes(proxyUrl), false);
});

test('anonymous staging enforces HTTP, redirects, credentials, size and complete-body bounds', async t => {
  const s = await serverFor(t), media = new MediaDownloads(); t.after(() => media.close());
  const item = await media.stage(`${s.origin}/redirect?token=private-token`, { timeoutMs: 4000 });
  assert.deepEqual(await readFile(item.handle), fixture);
  await item.release(); await absent(item.handle);
  for (const path of ['auth', 'large', 'chunked-large', 'empty', 'bad-redirect', 'loop', 'truncated']) {
    await assert.rejects(media.stage(`${s.origin}/${path}`, { timeoutMs: 4000 }), error => {
      assert.equal(error.code, 'media_download_failed');
      assert.equal(error.message, 'Anonymous media download failed');
      return true;
    });
  }
  const before = s.requests.length;
  await assert.rejects(media.stage(`${s.origin.replace('http://', 'http://private-user:private-password@')}/ok`, { timeoutMs: 1000 }), { code: 'media_download_failed' });
  assert.equal(s.requests.length, before);
  assert.equal(s.requests.filter(r => r.path === '/loop').length, 6);
  assert.equal(s.requests.filter(r => r.path === '/auth').length, 1);
  for (const { headers } of s.requests) for (const key of ['cookie', 'authorization', 'proxy-authorization']) assert.equal(headers[key], undefined);
  assert.equal(media.entries.size, 0);
  const directory = await media.directory; await media.close(); await absent(directory);
});

test('HTTPS downgrade is rejected before a second request and errors contain no source details', async () => {
  const media = new MediaDownloads(); let calls = 0;
  media._request = async () => { calls++; const response = Readable.from([]); response.statusCode = 302; response.headers = { location: 'http://private.example/audio' }; return response; };
  try {
    await assert.rejects(media.stage('https://private.example/file?token=secret', { timeoutMs: 1000 }), error => {
      assert.equal(error.code, 'media_download_failed'); assert.equal(error.message.includes('private'), false); return true;
    }); assert.equal(calls, 1);
  } finally { await media.close(); }
});

test('body and header stalls can be cancelled, bounded or closed without leaving partial files', async t => {
  const s = await serverFor(t), media = new MediaDownloads(); t.after(() => media.close());
  for (const path of ['stall', 'headers']) {
    const controller = new AbortController(); const before = s.requests.length;
    const work = media.stage(`${s.origin}/${path}`, { signal: controller.signal, timeoutMs: 4000 });
    const cancelled = assert.rejects(work, { code: 'cancelled' });
    await until(() => s.requests.length > before); controller.abort(); await cancelled;
    assert.equal(media.entries.size, 0);
  }
  await assert.rejects(media.stage(`${s.origin}/stall`, { timeoutMs: 60 }), { code: 'media_open_timeout' });
  const work = media.stage(`${s.origin}/headers`, { timeoutMs: 4000 });
  const cancelled = assert.rejects(work, { code: 'cancelled' }); await media.close(); await cancelled;
  assert.equal(media.entries.size, 0); await absent(await media.directory);
});

test('download diagnostics distinguish headers, completion and timeout without resource details', async t => {
  const s = await serverFor(t), logs = [];
  const media = new MediaDownloads({ onLog: entry => logs.push(entry) });
  t.after(() => media.close());
  const item = await media.stage(`${s.origin}/ok.mp3?token=private-token`, { timeoutMs: 4000 });
  await item.release();
  assert.deepEqual(logs.map(entry => entry.phase), ['headers', 'complete']);
  assert.equal(logs[0].receivedBytes, 0);
  assert.equal(logs[1].receivedBytes, fixture.length);
  assert.equal(logs[1].declaredBytes, fixture.length);
  assert.equal(logs[1].httpStatus, 200);
  assert.equal(logs[1].protocol, 'http');
  assert.equal(logs[1].background, false);
  assert.ok(logs[0].firstResponseMs >= 0);
  assert.equal(logs[0].firstByteMs, undefined);
  assert.equal(logs[1].firstResponseMs, logs[0].firstResponseMs);
  assert.ok(logs[1].firstByteMs >= logs[1].firstResponseMs);
  assert.equal(logs[1].firstByteMs + logs[1].transferMs + logs[1].idleMs, logs[1].durationMs);
  assert.equal(logs[1].timeoutReason, undefined);

  logs.length = 0;
  await assert.rejects(media.stage(`${s.origin}/stall?token=private-token`, { timeoutMs: 1000, stallTimeoutMs: 150 }), error => {
    assert.equal(error.code, 'media_open_timeout');
    assert.deepEqual(error.details, { stage: 'download' });
    return true;
  });
  assert.deepEqual(logs.map(entry => entry.phase), ['headers', 'error']);
  assert.equal(logs[1].code, 'media_open_timeout');
  assert.equal(logs[1].timeoutReason, 'stall');
  assert.ok(logs[1].idleMs > 0);
  assert.equal(logs[1].firstByteMs + logs[1].transferMs + logs[1].idleMs, logs[1].durationMs);
  assert.equal(logs[1].receivedBytes, fixture.length);
  assert.equal(logs[1].httpStatus, 200);
  assert.equal(logs[1].declaredBytes, undefined);
  assert.equal(JSON.stringify(logs).includes('private'), false);
  assert.equal(JSON.stringify(logs).includes(s.origin), false);

  logs.length = 0;
  await assert.rejects(media.stage(`${s.origin}/headers`, { timeoutMs: 100 }), { code: 'media_open_timeout' });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].phase, 'error');
  assert.equal(logs[0].timeoutReason, 'total');
  assert.equal(logs[0].firstResponseMs, undefined);
  assert.equal(logs[0].firstByteMs, undefined);
  assert.equal(logs[0].transferMs, undefined);
  assert.equal(logs[0].receivedBytes, 0);
  assert.equal(logs[0].httpStatus, undefined);
  assert.equal(logs[0].declaredBytes, undefined);
});

test('media traces follow redirects and never copy untrusted caller IDs to the log', async t => {
  const s = await serverFor(t), logs = [];
  const media = new MediaDownloads({ onLog: entry => logs.push(entry) });
  t.after(() => media.close());
  const traceId = randomUUID(), playInstanceId = randomUUID();
  const item = await media.stage(`${s.origin}/redirect`, { traceId, playInstanceId, background: true, version: 0 });
  await item.release();
  assert.deepEqual(logs.map(e => e.httpStatus), [302, 200, 200]);
  for (const event of logs) {
    assert.equal(event.traceId, traceId);
    assert.equal(event.playInstanceId, playInstanceId);
    assert.equal(event.version, 0);
    assert.equal(event.background, true);
    assert.equal(event.firstResponseMs, logs[0].firstResponseMs);
  }
  logs.length = 0;
  await assert.rejects(media.stage(`${s.origin}/auth`, {
    traceId: 'private-token', playInstanceId: 'preload:netease:123', background: 'private', version: 'private',
  }), { code: 'media_download_failed' });
  assert.match(logs[0].traceId, /^[0-9a-f-]{36}$/);
  assert.equal(logs[0].playInstanceId, undefined);
  assert.equal(logs[0].version, undefined);
  assert.equal(logs[0].background, false);
  assert.doesNotMatch(JSON.stringify(logs), /private|netease/);
});

test('download failure and cancellation keep safe stages even when diagnostics throw', async t => {
  const s = await serverFor(t);
  const media = new MediaDownloads({ onLog: () => { throw new Error('diagnostics unavailable'); } });
  t.after(() => media.close());
  const item = await media.stage(`${s.origin}/ok.mp3`, { timeoutMs: 4000 });
  await item.release();
  await assert.rejects(media.stage(`${s.origin}/auth`, { timeoutMs: 4000 }), error => {
    assert.equal(error.code, 'media_download_failed');
    assert.deepEqual(error.details, { stage: 'download' });
    return true;
  });
  const logs = [];
  media.onLog = entry => logs.push(entry);
  const controller = new AbortController(), before = s.requests.length;
  const loading = media.stage(`${s.origin}/headers`, { timeoutMs: 4000, signal: controller.signal });
  const cancelled = assert.rejects(loading, { code: 'cancelled' });
  await until(() => s.requests.length > before);
  controller.abort(); await cancelled;
  assert.equal(logs.at(-1).phase, 'cancelled');
  assert.equal(logs.at(-1).code, 'cancelled');
  assert.equal(logs.at(-1).timeoutReason, undefined);
  assert.equal(media.entries.size, 0);
});

test('interleaved downloads for one instance keep their original versions when the old one finishes last', async t => {
  const s = await serverFor(t), logs = [];
  const media = new MediaDownloads({ onLog: entry => logs.push(entry) });
  t.after(() => media.close());
  const controller = new AbortController(), playInstanceId = randomUUID();
  const pending = media.stage(`${s.origin}/stall`, { playInstanceId, version: 3, timeoutMs: 4000, signal: controller.signal });
  const cancelled = assert.rejects(pending, { code: 'cancelled' });
  await until(() => logs.some(entry => entry.phase === 'headers'));
  const completed = await media.stage(`${s.origin}/ok.mp3`, { playInstanceId, version: 4, timeoutMs: 4000 });
  await completed.release();
  controller.abort(); await cancelled;
  assert.deepEqual(logs.map(entry => entry.phase), ['headers', 'headers', 'complete', 'cancelled']);
  assert.ok(logs.every(entry => entry.playInstanceId === playInstanceId));
  assert.deepEqual(logs.map(entry => entry.version), [3, 4, 4, 3]);
  const [first, second, complete, cancellation] = logs;
  assert.match(first.traceId, /^[0-9a-f-]{36}$/);
  assert.match(second.traceId, /^[0-9a-f-]{36}$/);
  assert.notEqual(first.traceId, second.traceId);
  assert.equal(complete.traceId, second.traceId);
  assert.equal(cancellation.traceId, first.traceId);
});

function serviceFor(t, mediaDownloads = new MediaDownloads()) {
  const calls = [], logs = [];
  const supervisor = { connected: true, generation: 1,
    async request(command) {
      calls.push(command);
      if (['load', 'preload'].includes(command.type)) assert.deepEqual(await readFile(command.resource), fixture);
      return { positionMs: 0, preloaded: command.type === 'preload' || command.usePreload === true, playing: false };
    }, async dispose() {},
  };
  const service = new PlaybackService({ supervisor, mediaDownloads, onLog: e => logs.push(e) });
  t.after(() => service.close()); return { service, supervisor, calls, logs, mediaDownloads };
}

test('Playback retains local leases through preload swaps and cleans them on replacement/stop', async t => {
  const s = await serverFor(t), downloads = [];
  const h = serviceFor(t, new MediaDownloads({ onLog: entry => downloads.push(entry) }));
  const a = { handle: `${s.origin}/a.mp3` }, b = { handle: `${s.origin}/b.mp3` };
  await h.service.load({ resource: a, playInstanceId: 'a', version: 1 });
  const old = h.calls.find(c => c.type === 'load').resource;
  await h.service.preload({ resource: b, version: 1 });
  const standby = h.calls.find(c => c.type === 'preload').resource;
  assert.equal(h.service._preload.download, null);
  assert.equal((await h.service.preload({ resource: b, version: 1 })).preloaded, true);
  assert.equal(h.service.isPreloaded(b), true);
  await h.service.load({ resource: b, playInstanceId: 'b', version: 2, usePreload: true });
  assert.equal(h.calls.filter(c => c.type === 'load').at(-1).resource, standby);
  assert.equal(h.calls.filter(c => c.type === 'load').at(-1).usePreload, true);
  assert.equal(s.requests.length, 2, 'consuming a ready standby must not download again');
  const [foreground, background] = downloads.filter(e => e.phase === 'complete');
  const handoff = h.logs.find(e => e.type === 'media-handoff');
  assert.equal(foreground.version, 1);
  assert.equal(background.version, 1);
  assert.equal(handoff.traceId, background.traceId);
  assert.equal(handoff.version, 2);
  await absent(old); await access(standby);
  await h.service.stop({ version: 3 }); await absent(standby);
  assert.equal(JSON.stringify(h.logs).includes('http://'), false);
  await h.service.load({ resource: a, playInstanceId: 'stop-error', version: 4 });
  const failedStopFile = h.service._mediaActive.handle;
  h.supervisor.request = async () => { throw new Error('synthetic host loss'); };
  await assert.rejects(h.service.stop({ version: 5 }), /synthetic host loss/);
  await absent(failedStopFile);
});

test('pause cancels a pending download before any load reaches the host', async t => {
  const s = await serverFor(t), h = serviceFor(t);
  const loading = h.service.load({ resource: { handle: `${s.origin}/headers` }, playInstanceId: 'a', version: 1 });
  const cancelled = assert.rejects(loading, { code: 'cancelled' });
  await until(() => s.requests.length > 0); await h.service.pause({ version: 2 }); await cancelled;
  assert.equal(h.calls.filter(c => c.type === 'load').length, 0);
  assert.equal(h.mediaDownloads.entries.size, 0);
});

test('a late staging result cannot replace or delete a newer load and open keeps the shared deadline', async t => {
  let releaseOld; const released = [], commands = [];
  const lease = handle => ({ handle, release: async () => released.push(handle) });
  const staging = { stage: async handle => handle.endsWith('/old') ? new Promise(resolve => { releaseOld = () => resolve(lease('old-local')); })
    : (await delay(25), lease('new-local')), cleanup: async () => {}, close: async () => {} };
  const supervisor = { async request(command) { commands.push(command); return { positionMs: 0 }; }, async dispose() {} };
  const service = new PlaybackService({ supervisor, mediaDownloads: staging, openTimeoutMs: 1000 }); t.after(() => service.close());
  const old = service.load({ resource: { handle: 'https://example.invalid/old' }, playInstanceId: 'old', version: 1 });
  const cancelled = assert.rejects(old, { code: 'cancelled' }); await until(() => releaseOld);
  await service.load({ resource: { handle: 'https://example.invalid/new' }, playInstanceId: 'new', version: 2 });
  releaseOld(); await cancelled;
  assert.equal(service.active.playInstanceId, 'new');
  assert.deepEqual(released, ['old-local']);
  const load = commands.find(c => c.type === 'load');
  assert.equal(load.resource, 'new-local');
  assert.ok(load.openTimeoutMs > 0 && load.openTimeoutMs < 1000, 'download and local open must not receive separate full budgets');
});

test('a mute command during staging is not undone by the captured load options', async t => {
  let finish, commandMuted;
  const staging = { stage: () => new Promise(resolve => { finish = () => resolve({ handle: 'local-media', release: async () => {} }); }), cleanup: async () => {}, close: async () => {} };
  const supervisor = { async request(command) {
    if (command.type === 'load') commandMuted = command.muted;
    return { positionMs: 0, muted: command.muted };
  }, async dispose() {} };
  const service = new PlaybackService({ supervisor, mediaDownloads: staging }); t.after(() => service.close());
  const loading = service.load({ resource: { handle: 'https://example.invalid/media' }, playInstanceId: 'muted', version: 1, muted: false });
  await until(() => finish);
  await service.setMuted({ muted: true, version: 1 });
  finish(); await loading;
  assert.equal(commandMuted, true);
  assert.equal(service.muted, true);
});

test('volume changes during staging reach the load without cancelling it or overwriting the latest mute', async t => {
  let finish;
  const commands = [];
  const staging = { stage: () => new Promise(resolve => { finish = () => resolve({ handle: 'local-volume', release: async () => {} }); }), cleanup: async () => {}, close: async () => {} };
  const supervisor = { async request(command) {
    commands.push(command);
    return { positionMs: 0, muted: command.muted };
  }, async dispose() {} };
  const service = new PlaybackService({ supervisor, mediaDownloads: staging });
  t.after(() => service.close());
  const loading = service.load({ resource: { handle: 'https://example.invalid/media' }, playInstanceId: 'volume', version: 1, volume: 0.35, muted: false });
  await until(() => finish);
  await service.setVolume({ volume: 0.74, muted: true });
  assert.equal(service.acceptedVersion, 1);
  finish();
  await loading;
  assert.equal(commands.find(command => command.type === 'load').volume, 0.74);
  assert.equal(commands.find(command => command.type === 'load').muted, true);
  assert.equal(service.muted, true);
});

test('media download allows active streaming past stallTimeoutMs while failing fast when stalled', async t => {
  const server = createServer((req, res) => {
    if (req.url === '/slow-steady.mp3') {
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(fixture.length) });
      const third = Math.ceil(fixture.length / 3);
      res.write(fixture.subarray(0, third));
      setTimeout(() => res.write(fixture.subarray(third, third * 2)), 75);
      setTimeout(() => res.end(fixture.subarray(third * 2)), 150);
      return;
    }
    if (req.url === '/mid-stall.mp3') {
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(fixture.length) });
      res.write(fixture.subarray(0, 8));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const media = new MediaDownloads();
  t.after(() => media.close());

  // Steady chunks arrive every 75ms (150ms total > 110ms stall timeout, < 800ms total timeout): succeeds!
  const steady = await media.stage(`${origin}/slow-steady.mp3`, { timeoutMs: 800, stallTimeoutMs: 110 });
  assert.deepEqual(await readFile(steady.handle), fixture);
  await steady.release();

  // Mid-stream stall with no bytes for >110ms fails fast well before 2000ms total timeout.
  const started = Date.now();
  await assert.rejects(
    media.stage(`${origin}/mid-stall.mp3`, { timeoutMs: 2000, stallTimeoutMs: 110 }),
    { code: 'media_open_timeout' },
  );
  assert.ok(Date.now() - started < 900, 'stalled stream fails near stallTimeoutMs instead of waiting for total timeout');
});

test('staged media keeps exact bytes across chunk boundaries and drops completed transfer state', async t => {
  const bytes = Buffer.alloc(3 * 1024 * 1024 + 77);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + (i >> 13)) % 251;
  const server = createServer((req, res) => {
    if (req.url === '/length') res.setHeader('content-length', bytes.length);
    for (let offset = 0; offset < bytes.length; offset += 32749) res.write(bytes.subarray(offset, offset + 32749));
    res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const media = new MediaDownloads();
  t.after(() => media.close());
  for (const path of ['length', 'chunked']) {
    const file = await media.stage('http://127.0.0.1:' + server.address().port + '/' + path);
    assert.deepEqual(await readFile(file.handle), bytes);
    const [entry] = media.entries;
    assert.equal(entry.done, null);
    assert.equal(entry.controller, null);
    await file.release();
    await absent(file.handle);
  }
});

test('custom response buffers remain reusable even when a full allocation is delivered twice', async t => {
  const chunk = Buffer.alloc(64 * 1024, 91);
  const expected = Buffer.concat([chunk, chunk]);
  const media = new MediaDownloads({ network: {
    async request() {
      return Object.assign(Readable.from([chunk, chunk]), { statusCode: 200, headers: {} });
    },
  } });
  t.after(() => media.close());
  const file = await media.stage('https://fixture.invalid/local');
  assert.deepEqual(await readFile(file.handle), expected);
  assert.equal(chunk.byteLength, 65536);
  await file.release();
});
