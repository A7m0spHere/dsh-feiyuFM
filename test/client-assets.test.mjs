import test from 'node:test';
import assert from 'node:assert/strict';
import { registerClientAssets } from '../index.js';
import { clientArtwork } from '../src/ui/artwork-assets.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

async function serve(t, routes) {
  const server = createServer((req, res) => routes.get(req.url).handler(req, res));
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}

test('FeiyuFM bundled artwork whitelist serves all 11 assets and unloads cleanly', async t => {
  const routes = new Map();
  let effectCleanup;
  let disposed = 0;
  registerClientAssets({
    webServer: { register(route) { routes.set(route.path, route); return () => { disposed += 1; routes.delete(route.path); }; } },
    effect(fn) { effectCleanup = fn(); },
  });
  assert.deepEqual([...routes.keys()].sort(), [...clientArtwork().files.keys()].sort());
  assert.ok(routes.has('/fishfm/assets/whale-pot-dance.gif'));
  assert.equal(routes.size, 11);
  assert.deepEqual(clientArtwork().capabilities, { gif: true, dolls: ['glm', 'deepseek', 'claude', 'gemini', 'gpt', 'grok'] });
  const count = routes.size;
  const origin = await serve(t, routes);
  for (const [path, file] of clientArtwork().files) {
    const bytes = readFileSync(file);
    for (const method of ['HEAD', 'GET']) {
      const response = await fetch(origin + path, { method });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), path.endsWith('.gif') ? 'image/gif' : 'image/png');
      assert.equal(response.headers.get('content-length'), String(bytes.length));
      assert.equal(response.headers.get('cache-control'), 'public, max-age=3600');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      const body = Buffer.from(await response.arrayBuffer());
      assert.deepEqual(body, method === 'HEAD' ? Buffer.alloc(0) : bytes);
    }
  }
  const url = origin + '/fishfm/assets/dolls/doll-grok.png';
  const rejected = await fetch(url, { method: 'POST' });
  assert.equal(rejected.status, 405);
  assert.equal(rejected.headers.get('allow'), 'GET, HEAD');
  await (await fetch(url)).body.cancel();
  assert.equal((await fetch(url, { method: 'HEAD' })).status, 200);
  effectCleanup();
  assert.equal(disposed, count);
  assert.equal(routes.size, 0);
});

test('an older or incomplete installation without effect artwork falls back to three PNGs', async t => {
  const root = mkdtempSync(join(tmpdir(), 'fm-art-'));
  const routes = new Map();
  let cleanup;
  try {
    for (const name of ['idle', 'listening', 'dj']) copyFileSync(fileURLToPath(new URL(`../src/ui/assets/whale-${name}.png`, import.meta.url)), join(root, `whale-${name}.png`));
    assert.deepEqual(clientArtwork(root).capabilities, { gif: false, dolls: [] });
    registerClientAssets({ effect(fn) { cleanup = fn(); }, webServer: { register(route) {
      routes.set(route.path, route); return () => routes.delete(route.path);
    } } }, { assetRoot: root });
    assert.equal(routes.size, 3);
    const origin = await serve(t, routes);
    rmSync(join(root, 'whale-idle.png'));
    const missing = await fetch(origin + '/fishfm/assets/whale-idle.png');
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), '');
    cleanup(); assert.equal(routes.size, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
