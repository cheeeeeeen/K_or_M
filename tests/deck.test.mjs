import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeDeck, decodeDeck } from '../server/core.mjs';
import { encodeOpponents, parseOpponents, decodeOpponents } from '../server/opponents.mjs';
import { decodeKm, deckCards, opponentEntries, deckSummary, fnv1a } from '../src/deck.mjs';

test('deckCards 与服务端 decodeDeck 结果一致', () => {
  const id = encodeDeck([['Forest', 30], ['Island', 30]]);
  assert.deepEqual(deckCards(id), decodeDeck(id));
});

test('deckCards 正确处理非 ASCII 牌名', () => {
  const id = encodeDeck([['树林', 30], ['Mishra’s Bauble', 30]]);
  assert.deepEqual(deckCards(id), decodeDeck(id));
});

test('opponentEntries 与服务端 decodeOpponents 结果一致', () => {
  const id = encodeOpponents(parseOpponents('Aggro 25%\nControl 75%'));
  assert.deepEqual(opponentEntries(id), decodeOpponents(id));
  assert.deepEqual(opponentEntries(id), [['Aggro', 1], ['Control', 3]]);
});

test('解码拒绝错误前缀、坏载荷与 null 载荷', () => {
  const deck = encodeDeck([['Forest', 60]]);
  assert.throws(() => deckCards(deck.replace('km1.', 'kmo1.')));
  assert.throws(() => opponentEntries(deck));
  assert.throws(() => deckCards('km1.@@@@'));
  assert.throws(() => deckCards('not-an-id'));
  assert.throws(() => deckCards(null));
  // payload 为 null：服务端同位置会抛未本地化的 TypeError，这里必须是受控错误
  const nullPayload = 'km1.' + Buffer.from('null').toString('base64url');
  assert.throws(() => deckCards(nullPayload), /v1|前缀|列表/);
});

test('deckSummary 给出种类数、总张数与前三主牌', () => {
  const id = encodeDeck([['Forest', 20], ['Island', 30], ['Mox Opal', 4], ['Preordain', 6]]);
  const s = deckSummary(id);
  assert.equal(s.kinds, 4);
  assert.equal(s.total, 60);
  assert.deepEqual(s.top, ['Island ×30', 'Forest ×20', 'Preordain ×6']);
  assert.equal(deckSummary(id, 1).top.length, 1);
});

test('fnv1a 稳定、定长、区分不同输入', () => {
  assert.equal(fnv1a(''), '811c9dc5');
  assert.equal(fnv1a('km1.DECK1'), '60be3e7a');
  assert.equal(fnv1a('km1.DECK2'), '5fbe3ce7');
  assert.equal(fnv1a('kmo1.SET1'), '166902aa');
  assert.equal(fnv1a('km1.DECK1'), fnv1a('km1.DECK1'));
  const id = encodeDeck([['Forest', 60]]);
  assert.match(fnv1a(id), /^[0-9a-f]{8}$/);
});
