import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { encodeDeck, draw, drawScenario } from '../server/core.mjs';
import { parseOpponents, encodeOpponents, decodeOpponents, drawOpponent, opponentSet } from '../server/opponents.mjs';
import { openStore } from '../server/store.mjs';

const deckId = encodeDeck([['Forest', 60]]);
const setId = encodeOpponents(parseOpponents('Aggro 25%\nControl 75%'));
const bottomsFor = (decision, index = '3') => {
  const hand = draw(deckId, 'default', index), size = drawScenario(deckId, 'default', index).handSize;
  return decision === 'keep' || decision === 'snap_keep' ? [...hand.slice(0, 7 - size)].sort() : [];
};

test('percentage precision, exact normalization, duplicates, ignored Others and reversible canonical identity', () => {
  assert.deepEqual(decodeOpponents(setId), [['Aggro', 1], ['Control', 3]]);
  assert.equal(encodeOpponents(parseOpponents('Control 0.30\nAggro 0.05\nAggro 0.05\n oThErS 90%')), setId);
  assert.equal(encodeOpponents(parseOpponents('Control 30%\nAggro 10%\nOther 60%\nZero 0%')), setId);
  assert.deepEqual(parseOpponents('A 0.0001\nB 99.99%'), [['A', 1], ['B', 9999]]);
  assert.throws(() => parseOpponents('A 0.00001')); assert.throws(() => parseOpponents('A 0.001%'));
  for (const text of ['Others 100%', 'A 0%', 'A -10%', 'A 101%', 'A NaN', 'A 10', 'A']) assert.throws(() => parseOpponents(text));
  assert.throws(() => decodeOpponents(setId + '=')); assert.throws(() => drawOpponent(deckId, 'default', '1', ''));
  const sample = readFileSync(new URL('../examples/scg-dallas-metagame.txt', import.meta.url), 'utf8');
  const entries = parseOpponents(sample), set = opponentSet(encodeOpponents(entries));
  assert.equal(entries.length, 15); assert.equal(set.total, 672);
  assert.equal(entries.find(r => r[0] === 'Izzet Prowess')[1], 102);
  assert.ok(entries.every(r => !/^others?$/i.test(r[0])));
});

test('weighted replay uses an independent domain and preserves existing hand/turn order', () => {
  const hand = draw(deckId, 'default', '1'), scenario = drawScenario(deckId, 'default', '1');
  assert.equal(drawOpponent(deckId, 'default', '1'), null);
  const sequence = Array.from({ length: 8 }, (_, i) => drawOpponent(deckId, 'default', String(i + 1), setId).type);
  assert.deepEqual(sequence, ['Aggro', 'Control', 'Control', 'Control', 'Aggro', 'Control', 'Control', 'Aggro']);
  let aggro = 0;
  for (let i = 1; i <= 2000; i++) if (drawOpponent(deckId, 'default', String(i), setId).type === 'Aggro') aggro++;
  assert.ok(aggro > 400 && aggro < 600, `Unexpected 25% share: ${aggro}/2000`);
  const onlyA = encodeOpponents(parseOpponents('A 100%')), onlyB = encodeOpponents(parseOpponents('B 100%'));
  assert.equal(drawOpponent(deckId, 'default', '1', onlyA).type, 'A');
  assert.equal(drawOpponent(deckId, 'default', '1', onlyB).type, 'B');
  assert.deepEqual(draw(deckId, 'default', '1'), hand); assert.deepEqual(drawScenario(deckId, 'default', '1'), scenario);
  assert.equal(drawOpponent(deckId, 'default', '1', setId).type, sequence[0]);
});

test('per-opponent answers merge by union, keep latest choice, and reject forged types', () => {
  const store = openStore(':memory:'), other = openStore(':memory:');
  try {
    const input = { deckId, seed: 'default', index: '3', userName: 'matchups', opponentSetId: setId };
    const first = store.save({ ...input, answers: [{ opponentType: 'Aggro', decision: 'keep', bottoms: bottomsFor('keep') }] });
    assert.equal(first.length, 1); assert.equal(first[0].v, 4); assert.equal(first[0].opponent.type, 'Aggro');
    const viewer = randomUUID();
    assert.equal(store.stats(deckId, first[0].hand, viewer, first[0].scenario, first[0].opponent).counts.keep, 1);
    const merged = store.save({
      ...input,
      answers: [
        { opponentType: 'Aggro', decision: 'neutral', bottoms: [] },
        { opponentType: 'Control', decision: 'mulligan', bottoms: [] },
      ],
    });
    assert.equal(merged.find(r => r.opponent.type === 'Aggro').id, first[0].id);
    const saved = store.answers(first[0].userId, deckId, 'default', '3', setId);
    assert.equal(saved.length, 2);
    assert.equal(saved.find(r => r.opponent.type === 'Aggro').decision, 'neutral');
    store.save({ ...input, userName: 'peer', answers: [{ opponentType: 'Control', decision: 'snap_mull', bottoms: [] }] });
    assert.equal(store.stats(deckId, first[0].hand, first[0].userId, first[0].scenario, { setId, type: 'Control' }).counts.snap_mull, 1);
    const exported = store.export(); assert.equal(other.import(exported).added, 3); assert.equal(other.import(exported).skipped, 3); assert.equal(other.export(), exported);
    const aggro = saved.find(r => r.opponent.type === 'Aggro');
    for (const opponent of [{ ...aggro.opponent, type: 'Forged' }, { setId, type: 'Missing' }, { setId: null, type: 'Aggro' }]) {
      assert.throws(() => other.import(JSON.stringify({ ...aggro, id: randomUUID(), opponent })));
    }
    assert.equal(other.export(), exported);
  } finally { store.db.close(); other.db.close(); }
});
