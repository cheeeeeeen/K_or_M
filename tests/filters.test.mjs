import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fnv1a } from '../src/deck.mjs';
import { emptyFilters, applyFilters, encodeHash, decodeHash, describeDataset, availableOf } from '../src/filters.mjs';

const FULL = readFileSync(new URL('./fixtures/decisions.jsonl', import.meta.url), 'utf8')
  .split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s));
const token = id => fnv1a(id);

test('空筛选放行全部记录', () => {
  assert.equal(applyFilters(FULL, emptyFilters(), token).length, 438);
});

test('按用户与套牌筛选', () => {
  const one = applyFilters(FULL, { ...emptyFilters(), users: ['U1'] }, token);
  assert.equal(one.length, 368);
  assert.ok(one.every(r => r.userName === 'U1'));
  const none = applyFilters(FULL, { ...emptyFilters(), users: ['不存在'] }, token);
  assert.equal(none.length, 0);
  const deckId = FULL[0].deckId;
  const byDeck = applyFilters(FULL, { ...emptyFilters(), decks: [token(deckId)] }, token);
  assert.ok(byDeck.length > 0 && byDeck.every(r => r.deckId === deckId));
});

test('按先后手与对手类型筛选', () => {
  assert.equal(applyFilters(FULL, { ...emptyFilters(), turn: 'play' }, token).length, 233);
  assert.equal(applyFilters(FULL, { ...emptyFilters(), turn: 'draw' }, token).length, 205);
  const none = applyFilters(FULL, { ...emptyFilters(), opponents: ['none'] }, token);
  assert.equal(none.length, 24, 'none 必须选中没有对手集合的 v2 记录');
  const prowess = applyFilters(FULL, { ...emptyFilters(), opponents: ['Izzet Prowess'] }, token);
  assert.equal(prowess.length, 63);
});

test('多个筛选条件取交集', () => {
  const f = { ...emptyFilters(), users: ['U1'], turn: 'play' };
  const got = applyFilters(FULL, f, token);
  assert.equal(got.length, FULL.filter(r => r.userName === 'U1' && r.scenario?.onPlay === true).length);
  assert.ok(got.every(r => r.userName === 'U1' && r.scenario.onPlay === true));
});

test('hash 往返还原', () => {
  const f = { users: ['U1', 'U2'], decks: ['60be3e7a'], turn: 'play', opponents: ['Izzet Prowess', 'none'], split: 'user', cross: 'deck', sort: 'n' };
  const available = { users: new Set(['U1', 'U2']), deckTokens: new Map([['60be3e7a', 'km1.X']]), opponents: new Set(['Izzet Prowess', 'none']) };
  assert.deepEqual(decodeHash(encodeHash(f, false), available), f);
  assert.equal(encodeHash(emptyFilters(), false), '');
});

test('hash 中未知的引用被忽略，其余照常应用', () => {
  const available = { users: new Set(['U1']), deckTokens: new Map(), opponents: new Set(['Izzet Prowess']) };
  const f = decodeHash('#u=U1,幽灵用户&op=Izzet%20Prowess,幽灵对手&split=user', available);
  assert.deepEqual(f.users, ['U1']);
  assert.deepEqual(f.opponents, ['Izzet Prowess']);
  assert.equal(f.split, 'user');
});

test('hash 中的非法枚举值退回默认，空值视为全选', () => {
  const available = { users: new Set(['U1']), deckTokens: new Map(), opponents: new Set() };
  const f = decodeHash('#sc=sideways&split=galaxy&x=galaxy&sort=galaxy&u=', available);
  assert.deepEqual(f, emptyFilters());
  assert.equal(decodeHash('', available).split, 'none');
  assert.equal(decodeHash('#', available).turn, null);
});

test('含本地文件时 hash 带 local 标记', () => {
  assert.match(encodeHash({ ...emptyFilters(), turn: 'play' }, true), /(^|&)local=1(&|$)/);
  assert.doesNotMatch(encodeHash({ ...emptyFilters(), turn: 'play' }, false), /local=1/);
});

test('describeDataset 汇总各维度取值与计数', () => {
  const desc = describeDataset(FULL, token);
  assert.deepEqual(desc.users.map(u => u.count), [368, 36, 22, 8, 2, 1, 1]);
  assert.deepEqual(desc.decks.map(d => d.count), [367, 68, 2, 1]);
  assert.equal(desc.opponents.length, 16);
  assert.equal(desc.opponents.reduce((n, o) => n + o.count, 0), 438);
  assert.ok(desc.decks.every(d => /^[0-9a-f]{8}$/.test(d.token)));
  assert.equal(new Set(desc.decks.map(d => d.token)).size, 4, '令牌不得碰撞');
  const empty = describeDataset([], token);
  assert.deepEqual(empty, { users: [], decks: [], opponents: [] });
});

test('availableOf 产出 decodeHash 需要的集合', () => {
  const a = availableOf(describeDataset(FULL, token));
  assert.ok(a.users.has('U1'));
  assert.equal(a.deckTokens.size, 4);
  assert.ok(a.opponents.has('none'));
  const back = decodeHash('#u=U1&split=deck', a);
  assert.deepEqual(back.users, ['U1']);
  assert.equal(back.split, 'deck');
});
