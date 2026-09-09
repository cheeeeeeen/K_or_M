// 筛选状态与 URL hash 编解码。纯函数、无 DOM，因此可被 node --test 覆盖。
// null 表示「全选」，与空数组（什么都不选）语义不同。

// 令牌定义只有一份，与统计层共用，避免筛选与分组脱节。
import { groupKeys } from '../server/stats-core.mjs';

const SPLITS = ['none', 'user', 'deck', 'turn', 'opponent'];
const CROSSES = ['none', 'opponent', 'user', 'deck'];
const SORTS = ['rate', 'n', 'name'];
const TURNS = ['play', 'draw'];

export const emptyFilters = () => ({
  users: null, decks: null, turn: null, opponents: null,
  split: 'none', cross: 'opponent', sort: 'rate',
});

// deckToken 是一个 deckId -> 短令牌 的函数（见 src/deck.mjs 的 fnv1a）。
export function applyFilters(records, filters, deckToken) {
  const inSet = (list, value) => list === null || list.includes(value);
  return records.filter(r =>
    inSet(filters.users, groupKeys.user(r)) &&
    inSet(filters.decks, deckToken(r.deckId)) &&
    (filters.turn === null || groupKeys.turn(r) === filters.turn) &&
    inSet(filters.opponents, groupKeys.opponent(r)));
}

export function encodeHash(filters, hasLocal) {
  const parts = [];
  const list = (key, value) => { if (value && value.length) parts.push(`${key}=${value.map(encodeURIComponent).join(',')}`); };
  list('u', filters.users);
  list('d', filters.decks);
  if (filters.turn) parts.push('sc=' + filters.turn);
  list('op', filters.opponents);
  if (filters.split !== 'none') parts.push('split=' + filters.split);
  if (filters.cross !== 'opponent') parts.push('x=' + filters.cross);
  if (filters.sort !== 'rate') parts.push('sort=' + filters.sort);
  if (hasLocal) parts.push('local=1');
  return parts.length ? '#' + parts.join('&') : '';
}

// available 描述当前数据集里真实存在的取值；hash 里引用不存在的用户 / 套牌 /
// 对手类型时忽略该项而不是整体失败——链接可能来自另一份数据集。
export function decodeHash(hash, available) {
  const filters = emptyFilters();
  const params = new URLSearchParams((hash || '').replace(/^#/, ''));
  const pick = (key, allowed) => {
    const raw = params.get(key);
    if (raw === null || raw === '') return null;
    const kept = raw.split(',').map(decodeURIComponent).filter(v => allowed.has(v));
    return kept.length ? kept : null;
  };
  filters.users = pick('u', available.users);
  filters.decks = pick('d', new Set(available.deckTokens.keys()));
  filters.opponents = pick('op', available.opponents);
  const turn = params.get('sc');
  if (TURNS.includes(turn)) filters.turn = turn;
  const split = params.get('split');
  if (SPLITS.includes(split)) filters.split = split;
  const cross = params.get('x');
  if (CROSSES.includes(cross)) filters.cross = cross;
  const sort = params.get('sort');
  if (SORTS.includes(sort)) filters.sort = sort;
  return filters;
}

// 汇总当前数据集里每个维度真实存在的取值及其记录数，用于渲染筛选栏
// 以及校验 URL hash 里的引用。
export function describeDataset(records, deckToken) {
  const users = new Map(), decks = new Map(), opponents = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const r of records) {
    bump(users, groupKeys.user(r));
    const t = deckToken(r.deckId);
    if (!decks.has(t)) decks.set(t, { token: t, deckId: r.deckId, count: 0 });
    decks.get(t).count++;
    bump(opponents, groupKeys.opponent(r));
  }
  const byCount = (a, b) => b.count - a.count;
  return {
    // 显式字段名而非通用的「计算属性键」写法：后者会让 tsc 在消费方（analytics.ts）
    // 把 name/type 推断丢失成索引签名，报 TS2339。运行期输出与写法无关，只是为了类型检查。
    users: [...users].map(([name, count]) => ({ name, count })).sort(byCount),
    decks: [...decks.values()].sort(byCount),
    opponents: [...opponents].map(([type, count]) => ({ type, count })).sort(byCount),
  };
}

export const availableOf = desc => ({
  users: new Set(desc.users.map(u => u.name)),
  deckTokens: new Map(desc.decks.map(d => [d.token, d.deckId])),
  opponents: new Set(desc.opponents.map(o => o.type)),
});
