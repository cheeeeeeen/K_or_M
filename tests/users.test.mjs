import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { userIdentity } from '../server/users.mjs';
import { openStore } from '../server/store.mjs';
import { encodeDeck, draw, drawScenario } from '../server/core.mjs';

const bottomsFor = (deckId, decision, index = '1') => {
  const hand = draw(deckId, 'default', index), size = drawScenario(deckId, 'default', index).handSize;
  return decision === 'keep' || decision === 'snap_keep' ? [...hand.slice(0, 7 - size)].sort() : [];
};

test('custom user ID is normalized, stable across deployments, case sensitive and validated', () => {
  assert.deepEqual(userIdentity(' 张三-01 '), userIdentity('张三-01'));
  assert.deepEqual(userIdentity('e\u0301'), userIdentity('é'));
  assert.notEqual(userIdentity('Alice').userId, userIdentity('alice').userId);
  for (const value of [undefined, '', '  ', 'a b', '<script>', 'a'.repeat(41)]) assert.throws(() => userIdentity(value));
});
test('named users persist, own decisions, exclude themselves and round-trip', () => {
  const dir = mkdtempSync(join(tmpdir(), 'km-users-')); let store = openStore(join(dir, 'users.sqlite'));
  try {
    const a = store.registerUser('Alice'), b = store.registerUser('张三'), deckId = encodeDeck([['Forest', 60]]);
    const input = { deckId, seed: 'default', index: '3' };
    assert.equal(store.users().find(u => u.userId === a.userId).count, 0);
    const first = store.save({ ...input, userName: 'Alice', answers: [{ decision: 'keep', bottoms: bottomsFor(deckId, 'keep', '3') }] })[0];
    const other = store.save({ ...input, userName: '张三', answers: [{ decision: 'mulligan', bottoms: [] }] })[0];
    assert.equal(first.userName, 'Alice'); assert.equal(first.userId, a.userId);
    assert.notEqual(first.id, other.id); assert.equal(store.save({ ...input, userName: 'Alice', answers: [{ decision: 'keep', bottoms: bottomsFor(deckId, 'keep', '3') }] })[0].id, first.id);
    assert.equal(store.stats(first.deckId, first.hand, a.userId, first.scenario).counts.mulligan, 1);
    assert.equal(store.history(a.userId).total, 1); assert.equal(store.history(b.userId).records[0].decision, 'mulligan');
    assert.ok(store.export(a.userId).split('\n').every(s => JSON.parse(s).userName === 'Alice'));
    const exported = store.export(); store.db.close(); store = openStore(join(dir, 'users.sqlite'));
    assert.equal(store.users().length, 2); assert.equal(store.export(), exported);
    const copy = openStore(':memory:'); try {
      assert.equal(copy.import(exported).added, 2); assert.equal(copy.export(), exported);
      assert.equal(copy.users().find(u => u.userId === a.userId).userName, 'Alice');
      assert.throws(() => copy.import(JSON.stringify({ ...first, id: randomUUID(), userName: 'Impostor' })), /用户/);
    } finally { copy.db.close(); }
  } finally { store.db.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('history pagination and user filters return only requested records', () => {
  const store = openStore(':memory:'); try {
    const a = store.registerUser('pagination');
    for (let i = 0; i < 52; i++) {
      const deckId = encodeDeck([['Forest', 60 + i]]);
      store.save({ userName: 'pagination', deckId, seed: 'default', index: '3', answers: [{ decision: 'neutral', bottoms: [] }] });
    }
    assert.equal(store.history(a.userId).records.length, 50); assert.equal(store.history(a.userId, 50).records.length, 2);
    assert.equal(store.history(randomUUID()).total, 0); assert.throws(() => store.history(a.userId, -1)); assert.throws(() => store.export('bad'));
  } finally { store.db.close(); }
});
