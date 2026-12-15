// Opt-in real Keychain checks. Only random, synthetic accounts are touched.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.platform !== 'darwin') throw new Error('Keychain verification requires macOS');
const root = resolve(process.argv[2] ?? join(import.meta.dirname, '..'));
const { createPlatformCredentials } = await import(pathToFileURL(join(root, 'src/providers/credentials.mjs')));
const namespace = randomUUID();
const store = suffix => createPlatformCredentials({ directory: join(root, namespace, suffix) });
const a = store('a'), b = store('b');
const reference = 'fishfm/synthetic-acceptance';
assert.equal(a.describe(reference).present, false);
assert.equal(b.describe(reference).present, false);
try {
  const first = randomUUID(), updated = randomUUID();
  a.write(reference, first);
  assert.equal(a.describe(reference).present, true);
  assert.ok(store('a').read(reference) === first);
  assert.equal(b.read(reference), null);
  a.write(reference, updated);
  assert.ok(store('a').read(reference) === updated);
} finally {
  a.delete(reference);
}
assert.equal(a.read(reference), null);
assert.equal(a.describe(reference).present, false);
console.log('PASS macOS Keychain write, helper restart, directory isolation, update, delete and absence');
