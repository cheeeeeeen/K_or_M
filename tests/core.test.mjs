import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseDeck, encodeDeck, decodeDeck, draw, drawScenario, drawHandSize, statistics, normalizeBottoms } from '../server/core.mjs';
import { openStore } from '../server/store.mjs';
import { selectCard, cardResolver } from '../server/cards.mjs';

const deckId = encodeDeck([['Forest', 30], ['Island', 30]]);
const keepBottoms = (id, seed, index, decision = 'keep') => {
  const hand = draw(id, seed, index), size = drawScenario(id, seed, index).handSize;
  return decision === 'keep' || decision === 'snap_keep' ? [...hand.slice(0, 7 - size)].sort() : [];
};
const saveKeep = (store, input) => store.save({
  ...input,
  answers: [{ decision: input.decision || 'keep', bottoms: keepBottoms(input.deckId, input.seed, input.index, input.decision || 'keep') }],
})[0];

test('canonical deck is reversible, order independent and duplicate rows merge', () => {
  assert.equal(encodeDeck(parseDeck('30 Island\n\n10 Forest\n20 Forest')), deckId);
  assert.deepEqual(decodeDeck(deckId), [['Forest', 30], ['Island', 30]]);
  assert.throws(() => parseDeck('59 Forest')); assert.throws(() => parseDeck('0 Island\n60 Forest'));
  assert.throws(() => parseDeck('60 Forest\nSideboard')); assert.throws(() => decodeDeck(deckId + '='));
});
test('fixed draw vector and random access', () => {
  const expected = draw(deckId, 'default', '1');
  assert.deepEqual(expected, ['Forest', 'Island', 'Island', 'Forest', 'Forest', 'Island', 'Forest']);
  draw(deckId, 'another', '999'); assert.deepEqual(draw(deckId, 'default', '1'), expected);
  assert.throws(() => draw(deckId, 'default', '01')); assert.throws(() => draw(deckId, 'default', '0')); assert.throws(() => draw(deckId, 'default', '1', 'v2'));
  assert.notDeepEqual(draw(deckId, 'default', '2'), expected);
});
test('sampling without replacement never exceeds available copies', () => {
  const id = encodeDeck([['Forest', 59], ['Rare', 1]]);
  for (let i = 1; i <= 500; i++) { const h = draw(id, 'default', String(i)); assert.equal(h.length, 7); assert.ok(h.filter(n => n === 'Rare').length <= 1); }
});
test('statistics count the five decision labels', () => {
  const s = statistics([{ decision: 'snap_keep' }, { decision: 'keep' }, { decision: 'keep' }, { decision: 'mulligan' }]);
  assert.equal(s.total, 4); assert.deepEqual(s.counts, { snap_keep: 1, keep: 2, neutral: 0, mulligan: 1, snap_mull: 0 });
  assert.equal(statistics([]).total, 0);
});
test('hand size is independent, reproducible and uses 7/6/5 buckets', () => {
  assert.deepEqual(Array.from({ length: 12 }, (_, i) => drawHandSize(deckId, 'default', String(i + 1))), [7, 7, 7, 7, 7, 7, 5, 6, 7, 6, 7, 6]);
  const sixty = encodeDeck([['Forest', 60]]);
  assert.equal(drawHandSize(sixty, 'default', '1'), 5);
  assert.equal(drawScenario(sixty, 'default', '1').handSize, 5);
  const before = draw(sixty, 'default', '1'), scenario = drawScenario(sixty, 'default', '1');
  drawHandSize(sixty, 'elsewhere', '999');
  assert.deepEqual(draw(sixty, 'default', '1'), before);
  assert.deepEqual(drawScenario(sixty, 'default', '1'), scenario);
  const counts = { 5: 0, 6: 0, 7: 0 };
  for (let i = 1; i <= 2000; i++) counts[drawHandSize(sixty, 'default', String(i))]++;
  assert.ok(counts[7] > 1100 && counts[7] < 1300, `7-card share ${counts[7]}`);
  assert.ok(counts[6] > 400 && counts[6] < 560, `6-card share ${counts[6]}`);
  assert.ok(counts[5] > 260 && counts[5] < 400, `5-card share ${counts[5]}`);
});
test('bottoms are required only for keep decisions below seven cards', () => {
  const sixty = encodeDeck([['Forest', 60]]), hand = draw(sixty, 'default', '1');
  assert.deepEqual(normalizeBottoms(hand, 'keep', 5, [hand[1], hand[0]]), [hand[0], hand[1]].sort());
  assert.deepEqual(normalizeBottoms(hand, 'neutral', 5, []), []);
  assert.throws(() => normalizeBottoms(hand, 'keep', 5, [hand[0]]));
  assert.throws(() => normalizeBottoms(hand, 'mulligan', 5, [hand[0]]));
  assert.throws(() => normalizeBottoms(hand, 'snap_keep', 5, ['Island', 'Island']));
});
test('SQLite survives reopen; retries, exclusions, imports, conflicts and validation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'km-test-')); let store = openStore(join(dir, 'test.sqlite'));
  try {
    const input = { deckId, seed: 'default', index: '1', userName: 'tester' };
    const first = saveKeep(store, input); const again = saveKeep(store, { ...input, decision: 'snap_keep' }); assert.equal(first.id, again.id);
    assert.equal(store.stats(deckId, first.hand, first.userId, first.scenario).total, 0);
    saveKeep(store, { ...input, userName: 'other', decision: 'mulligan' });
    assert.equal(store.stats(deckId, first.hand, first.userId, first.scenario).counts.mulligan, 1);
    assert.throws(() => store.save({ ...input, answers: [{ decision: 'keep', bottoms: ['Nope'] }] }));
    const exported = store.export(); store.db.close(); store = openStore(join(dir, 'test.sqlite')); assert.equal(store.export(), exported);
    assert.equal(store.import(exported).skipped, 2);
    const altered = { ...again, decision: 'neutral', bottoms: [] }; assert.equal(store.import(JSON.stringify(altered)).conflicts.length, 1);
    const invalid = { ...again, id: randomUUID(), hand: ['forged'] }; assert.throws(() => store.import(JSON.stringify(invalid))); assert.equal(store.export(), exported);
    const other = openStore(':memory:'); try { assert.equal(other.import(exported).added, 2); assert.equal(other.export(), exported); } finally { other.db.close(); }
  } finally { store.db.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('card resolver requires exact names and supports Chinese aliases', async () => {
  const items = [{ name: 'Forest Bear', oracle_id: 'bear' }, { name: 'Forest', oracle_id: 'forest', zhs_name: '树林', image_uris: { normal: 'https://images.mtgch.com/test' } }];
  assert.equal(selectCard(items, 'forest').name, 'Forest'); assert.equal(selectCard(items, '树林').name, 'Forest'); assert.throws(() => selectCard(items, 'Fore'));
  const store = openStore(':memory:'); let calls = 0;
  try { const resolve = cardResolver(store.db, async () => { calls++; return { ok: true, json: async () => ({ items, total_pages: 1 }) }; }); await resolve('Forest'); await resolve('Forest'); assert.equal(calls, 1); } finally { store.db.close(); }
});
test('play/draw has a fixed independent sequence and validates replay inputs', () => {
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => drawScenario(deckId, 'default', String(i + 1)).onPlay), [true, true, true, true, true, false, true, false]);
  const reordered = encodeDeck([['Island', 30], ['Forest', 30]]);
  assert.deepEqual(drawScenario(reordered, 'default', '6'), drawScenario(deckId, 'default', '6'));
  drawScenario(deckId, 'elsewhere', '999');
  assert.equal(drawScenario(deckId, 'default', '6').onPlay, false);
  assert.throws(() => drawScenario(deckId, '', '1')); assert.throws(() => drawScenario(deckId, 'default', '01')); assert.throws(() => drawScenario('bad', 'default', '1'));
});
test('hand size and turn order separate decisions, reject forged imports, and drop legacy records', () => {
  const store = openStore(':memory:'); const other = openStore(':memory:');
  try {
    const id = encodeDeck([['Forest', 60]]);
    const input = { deckId: id, seed: 'default', index: '3', userName: 'scene' };
    const first = saveKeep(store, input);
    assert.equal(first.scenario.handSize, 7);
    const second = saveKeep(store, { ...input, index: '1', decision: 'mulligan' });
    assert.equal(second.scenario.handSize, 5);
    assert.notEqual(first.id, second.id);
    const viewer = randomUUID();
    assert.equal(store.stats(id, first.hand, viewer, first.scenario).counts.keep, 1);
    assert.equal(store.stats(id, second.hand, viewer, second.scenario).counts.mulligan, 1);
    const exported = store.export(); assert.equal(other.import(exported).added, 2); assert.equal(other.export(), exported);
    assert.throws(() => other.import(JSON.stringify({ ...first, id: randomUUID(), scenario: { ...first.scenario, onPlay: !first.scenario.onPlay } })), /先后手|起手数量/);
    assert.throws(() => other.import(JSON.stringify({ ...first, v: 2, id: randomUUID() })), /版本/);
    assert.equal(other.export(), exported);
    const wipePath = join(tmpdir(), `km-wipe-${randomUUID()}.sqlite`);
    let wiped = openStore(wipePath);
    wiped.db.prepare('INSERT INTO decisions VALUES (?,?,?,?,?)').run(randomUUID(), id, 'legacy', first.userId, JSON.stringify({ v: 2 }));
    wiped.db.close();
    wiped = openStore(wipePath);
    assert.equal(wiped.db.prepare('SELECT COUNT(*) AS n FROM decisions').get().n, 0);
    wiped.db.close();
    rmSync(wipePath, { force: true });
  } finally { store.db.close(); other.db.close(); }
});
