import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.mjs';
import { encodeDeck, draw, drawScenario } from '../server/core.mjs';
import { encodeOpponents } from '../server/opponents.mjs';

const bottomsFor = (deckId, decision, index = '3') => {
  const hand = draw(deckId, 'default', index), size = drawScenario(deckId, 'default', index).handSize;
  return decision === 'keep' || decision === 'snap_keep' ? [...hand.slice(0, 7 - size)].sort() : [];
};

test('own deck statistics isolate user and deck, aggregate scenes and edits', () => {
  const store = openStore(':memory:'); try {
    const user = store.registerUser('deck-owner'), empty = store.registerUser('empty');
    const deckId = encodeDeck([['Forest', 60]]), otherDeck = encodeDeck([['Island', 60]]);
    const input = { userName: user.userName, deckId, seed: 'default', index: '3' };
    store.save({ ...input, answers: [{ decision: 'keep', bottoms: bottomsFor(deckId, 'keep') }] });
    store.save({ ...input, index: '1', answers: [{ decision: 'snap_keep', bottoms: bottomsFor(deckId, 'snap_keep', '1') }] });
    store.save({ ...input, opponentSetId: encodeOpponents([['Aggro', 1]]), answers: [{ opponentType: 'Aggro', decision: 'neutral', bottoms: [] }] });
    store.save({ ...input, opponentSetId: encodeOpponents([['Control', 1]]), answers: [{ opponentType: 'Control', decision: 'mulligan', bottoms: [] }] });
    store.save({ ...input, deckId: otherDeck, answers: [{ decision: 'keep', bottoms: bottomsFor(otherDeck, 'keep') }] });
    store.save({ ...input, userName: 'another-user', answers: [{ decision: 'snap_mull', bottoms: [] }] });
    const s = store.userDeckStats(user.userId, deckId);
    assert.equal(s.total, 4);
    assert.deepEqual(s.counts, { snap_keep: 1, keep: 1, neutral: 1, mulligan: 1, snap_mull: 0 });
    assert.deepEqual(s.cards, [['Forest', 60]]);
    const decks = store.userDecks(user.userId); assert.equal(decks.length, 2);
    assert.equal(decks.find(d => d.deckId === deckId).recordCount, 4);
    assert.equal(store.userDeckStats(user.userId, otherDeck).counts.keep, 1);
    store.save({ ...input, answers: [{ decision: 'snap_mull', bottoms: [] }] });
    const updated = store.userDeckStats(user.userId, deckId);
    assert.equal(updated.total, 4); assert.equal(updated.counts.keep, 0); assert.equal(updated.counts.snap_mull, 1);
    assert.deepEqual(store.userDecks(empty.userId), []);
    assert.equal(store.userDeckStats(empty.userId, deckId).total, 0);
    assert.throws(() => store.userDecks('bad')); assert.throws(() => store.userDeckStats(user.userId, 'bad'));
  } finally { store.db.close(); }
});
