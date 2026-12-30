// Exercise the pinned endpoint functions. Only replace the network boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MusicStore } from '../src/storage.mjs';
import { createMemoryCredentials } from '../src/providers/credentials-dpapi.mjs';
import { createNetEaseProvider } from '../src/providers/netease.mjs';

test('registration and cancelled calls avoid SDK execution, real endpoint modules load only on use', async t => {
  const require = createRequire(import.meta.url);
  const pkg = '@neteasecloudmusicapienhanced/api';
  const loaded = path => Boolean(require.cache[require.resolve(pkg + path)]);
  const store = new MusicStore();
  t.after(() => store.close());
  const provider = createNetEaseProvider({ store, credentials: createMemoryCredentials(), transport: { useSecret() {} } });
  const track = { provider: 'netease', providerTrackId: '1' };
  assert.equal(provider.getAccount().status, 'login_required');
  assert.ok(provider.getCapabilities());
  await assert.rejects(provider.getDiscoveryTracks(), { code: 'login_required' });
  await assert.rejects(provider.lyrics(track, { signal: AbortSignal.abort() }), { code: 'cancelled' });
  for (const path of ['', '/util/request.js', '/module/login_qr_key.js', '/module/lyric.js']) assert.equal(loaded(path), false);

  const dir = mkdtempSync(join(tmpdir(), 'netease-lazy-'));
  const key = process.platform === 'win32' ? 'TEMP' : 'TMPDIR';
  const previous = process.env[key];
  process.env[key] = dir;
  const token = join(dir, 'anonymous_token');
  writeFileSync(token, 'existing');
  const request = require.resolve(pkg + '/util/request.js');
  t.after(() => {
    delete require.cache[request];
    if (previous === undefined) delete process.env[key]; else process.env[key] = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const song = { id: 2, name: 'Song', ar: [{ name: 'Artist' }], dt: 180000 };
  const bodies = new Map([
    ['/api/login/qrcode/unikey', { unikey: 'fixture' }],
    ['/api/login/qrcode/client/login', { code: 803 }],
    ['/api/w/nuser/account/get', { profile: { userId: 7 } }],
    ['/api/song/lyric', { nolyric: true }],
    ['/api/v1/play/record', { weekData: [{ song }] }],
    ['/api/song/like/get', { ids: [2] }],
    ['/api/user/playlist', { playlist: [{ id: 5, creator: { userId: 7 } }] }],
    ['/api/v6/playlist/detail', { playlist: { trackIds: [{ id: 2 }] } }],
    ['/api/v3/song/detail', { songs: [song] }],
    ['/api/v3/discovery/recommend/songs', { data: { dailySongs: [] } }],
    ['/api/v1/radio/get', { data: [] }],
    ['/api/v1/discovery/simiSong', { songs: [song] }],
  ]);
  const calls = new Map();
  require.cache[request] = { loaded: true, exports: async (url, data, options) => {
    calls.set(url, options.cookie);
    assert.ok(bodies.has(url));
    return { status: 200, body: { code: 200, ...bodies.get(url) }, cookie: url.endsWith('/client/login') ? ['MUSIC_U=fixture; Path=/'] : [] };
  } };
  assert.match((await provider.beginLogin()).qrUrl, /fixture/);
  assert.equal(loaded('/module/login_qr_key.js'), true);
  assert.equal(loaded('/module/lyric.js'), false);
  assert.equal((await provider.pollLogin()).accountId, '7');
  assert.equal((await provider.lyrics(track)).status, 'instrumental');
  for (const source of ['recent', 'liked', 'playlist']) {
    assert.equal((await provider.getSeedTracks({ source, playlistId: '5' })).imported, 1);
  }
  assert.equal((await provider.getDiscoveryTracks({ seeds: [track] }))[0].providerTrackId, '2');
  assert.deepEqual(new Set(calls.keys()), new Set(bodies.keys()));
  for (const [url, cookie] of calls) {
    if (url.includes('/qrcode/') || url.endsWith('/lyric')) assert.deepEqual(cookie, {});
    else assert.equal(cookie.MUSIC_U, 'fixture', url);
  }
  assert.equal(readFileSync(token, 'utf8'), 'existing');
  assert.equal(loaded(''), false);
  assert.equal(loaded('/server.js'), false);
});
