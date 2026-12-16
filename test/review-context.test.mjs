import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { importSeedTracks } from '../src/environment.mjs';
import { activateMusicAccount } from '../src/music-account.mjs';
import { reviewContext, reviewedKeys, REVIEW_KEY } from '../src/recommendation-supply.mjs';
import { MusicStore } from '../src/storage.mjs';

const add = (store, ...ids) => importSeedTracks({ store, provider: 'netease', source: 'liked',
  tracks: ids.map(providerTrackId => ({ provider: 'netease', providerTrackId, title: 'Song' })) });

test('existing candidate reviews survive playback progress without scanning references again', t => {
  const store = new MusicStore();
  t.after(() => store.close());
  activateMusicAccount(store, 'netease', 'one');
  const settings = { discovery: true, discoveryRate: 0.5 };
  store.setCoreState({ settings });
  store.setSetting('recommendation_route_v1', { provider: 'route', model: 'entry' });
  store.setSetting('feedback_revision_v1', 2);
  store.setSetting('preference_reset_v1', { id: 'r1' });
  add(store, '2', '10');
  // Persisted with the original JSON layout and SQLite track_key ordering.
  const context = '32e5a449535d8b2bfdaaf2cecb39012456308cdff1b521dcb7d87ef91455f2a4';
  store.setSetting(REVIEW_KEY, { owner: 'one', context, entries: [{ key: 'netease:4', expiresAt: 20 }] });
  const reads = t.mock.method(store, 'listEnvironment').mock;
  assert.deepEqual([...reviewedKeys(store, 'one', 10)], ['netease:4']);
  store.setCoreState({ settings, current: { positionMs: 400 } });
  store.db.exec('UPDATE user_environment SET play_count = 2');
  assert.deepEqual([...reviewedKeys(store, 'one', 20)], []);
  assert.equal(store.transaction(() => reviewContext(store)), context);
  assert.equal(reads.callCount(), 1);
  add(store, '3');
  assert.deepEqual([...reviewedKeys(store, 'one', 10)], []);
  assert.equal(reviewContext(store), 'e64aa90d0ae5d6f4e289ca1bd2012bb092c4085832352c914916afa766e38554');
});

test('review context follows account, feedback, reset, route and exploration changes', t => {
  const store = new MusicStore();
  t.after(() => store.close());
  activateMusicAccount(store, 'netease', 'one');
  add(store, 'a');
  const previous = reviewContext(store);
  activateMusicAccount(store, 'netease', 'two');
  add(store, 'a');
  const current = reviewContext(store);
  assert.notEqual(current, previous);
  for (const [key, value] of [['feedback_revision_v1', 1], ['preference_reset_v1', { id: 'reset' }],
    ['recommendation_route_v1', { provider: 'route', model: 'new' }]]) {
    store.setSetting(key, value);
    assert.notEqual(reviewContext(store), current);
    store.removeSetting(key);
    assert.equal(reviewContext(store), current);
  }
  assert.notEqual(reviewContext(store, { settings: { discovery: false } }), current);
  assert.notEqual(reviewContext(store, { settings: { discoveryRate: 0.25 } }), current);
});

test('rolled-back references cannot poison a later transaction with the same change count', t => {
  const store = new MusicStore();
  t.after(() => store.close());
  add(store, 'a');
  const original = reviewContext(store);
  let transient;
  assert.throws(() => store.transaction(() => {
    store.db.exec("UPDATE user_environment SET track_key='netease:b'");
    transient = reviewContext(store);
    assert.notEqual(transient, original);
    throw new Error('rollback');
  }), /rollback/);
  store.db.exec("UPDATE user_environment SET track_key='netease:c'");
  const committed = reviewContext(store);
  assert.notEqual(committed, transient);
  assert.notEqual(committed, original);
  store.db.exec("UPDATE user_environment SET provider='qq'");
  const empty = reviewContext(store);
  assert.notEqual(empty, committed);
  store.db.exec("UPDATE user_environment SET provider='netease'");
  assert.equal(reviewContext(store), committed);
  store.db.exec('DELETE FROM user_environment');
  assert.equal(reviewContext(store), empty);
});

test('read-only review notices commits through a second SQLite connection', () => {
  const directory = mkdtempSync(join(tmpdir(), 'fishfm-review-'));
  const path = join(directory, 'fixture.sqlite');
  const reader = new MusicStore(path), writer = new MusicStore(path);
  try {
    reader.db.exec('PRAGMA query_only = ON');
    const empty = reviewContext(reader);
    add(writer, 'new');
    assert.notEqual(reviewContext(reader), empty);
    assert.equal(reviewContext(reader), reviewContext(writer));
  } finally {
    reader.close();
    writer.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
