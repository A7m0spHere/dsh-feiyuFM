// Run against a clean consumer outside the checkout, using only its installed files.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';

if (!process.argv[2]) throw new Error('Usage: node scripts/verify-installed-package.mjs <consumer-directory>');
const consumer = resolve(process.argv[2]);
const requireConsumer = createRequire(join(consumer, 'package.json'));
const root = dirname(requireConsumer.resolve('dsh-feiyufm/package.json'));
const checkout = fileURLToPath(new URL('../', import.meta.url));
assert.ok(!root.startsWith(checkout) || process.argv.includes('--dsh-profile'), 'Clean consumer must be outside this checkout');
const fromPackage = createRequire(join(root, 'package.json'));
const fromApi = createRequire(fromPackage.resolve('@neteasecloudmusicapienhanced/api'));
const fromPac = createRequire(fromApi.resolve('pac-proxy-agent'));
const fromUri = createRequire(fromPac.resolve('get-uri'));
let basicRoot = dirname(fromUri.resolve('basic-ftp'));
while (!existsSync(join(basicRoot, 'package.json'))) basicRoot = dirname(basicRoot);
const basic = JSON.parse(readFileSync(join(basicRoot, 'package.json'), 'utf8'));
const sourceManifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const expectedBasicFtp = sourceManifest.overrides?.['basic-ftp'];
assert.equal(basic.version, expectedBasicFtp, 'Installed consumer did not retain the FTP fix');
assert.ok(basicRoot.startsWith(join(root, 'node_modules')), 'FTP fix must come from the bundled runtime tree');

const plugin = await import(pathToFileURL(join(root, 'index.js')));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const expectedVersion = sourceManifest.version;
assert.equal(manifest.version, expectedVersion, 'Installed package does not match the prepared release');
const swift = readFileSync(join(root, 'src/playback/host/fishfm-macos-host.swift'), 'utf8');
assert.ok(swift.includes('\r\n') && !/(?<!\r)\n/.test(swift), 'Release helper source must use stable CRLF bytes');
assert.ok(existsSync(join(root, manifest.dsh.bundle.patch)));
assert.ok(existsSync(join(root, manifest.exports['./client'])));
const { clientArtwork } = await import(pathToFileURL(join(root, 'src/ui/artwork-assets.mjs')));
assert.deepEqual(clientArtwork().capabilities, { gif: true, dolls: ['glm', 'deepseek', 'claude', 'gemini', 'gpt', 'grok'] });
const routes = new Map(), cleanups = [];
plugin.registerClientAssets({ effect(work) { cleanups.push(work()); }, webServer: {
  register(route) { routes.set(route.path, route); return () => routes.delete(route.path); },
} });
assert.equal(routes.size, 11);
const artworkServer = createServer((req, res) => routes.get(req.url).handler(req, res));
try {
  await once(artworkServer.listen(0, '127.0.0.1'), 'listening');
  for (const [path, file] of clientArtwork().files) {
    const response = await fetch('http://127.0.0.1:' + artworkServer.address().port + path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), path.endsWith('.gif') ? 'image/gif' : 'image/png');
    const body = Buffer.from(await response.arrayBuffer());
    assert.ok(body.equals(readFileSync(file)));
    assert.ok(path.endsWith('.gif') ? body.subarray(0, 6).toString() === 'GIF89a'
      : body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  }
} finally {
  artworkServer.close();
  for (const cleanup of cleanups) cleanup();
}

const { CoreBridge } = await import(pathToFileURL(join(root, 'src/dsh-adapter.mjs')));
const command = plugin.coreCommand({ playback: 'fake', provider: 'fake', database: ':memory:', env: {} });
const bridge = new CoreBridge({ spawnCore: () => spawn(command.command, command.args, {
  env: command.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
}) });
try {
  await bridge.start();
  await bridge.command({ type: 'pause', commandId: 'package-smoke-pause' });
  const state = await bridge.request({ type: 'snapshot' });
  assert.equal(state.snapshot.paused, true);
} finally { await bridge.stop(); }

const { PlaybackSupervisor } = await import(pathToFileURL(join(root, 'src/playback/supervisor.mjs')));
const { PlaybackService } = await import(pathToFileURL(join(root, 'src/playback/service.mjs')));
const supervisor = new PlaybackSupervisor();
const service = new PlaybackService({ supervisor });
try {
  await supervisor.ensureHost();
  assert.equal((await service.hostSnapshot()).status, 'idle');
} finally { await service.close(); }
console.log(`ALL-PASS installed ${manifest.name}@${manifest.version}: FTP ${basic.version}, entry/assets/Core/${supervisor.backend.name}`);
