// 筛选状态与 URL hash 编解码。纯函数、无 DOM，因此可被 node --test 覆盖。
// null 表示「全选」，与空数组（什么都不选）语义不同。

const SPLITS = ['none', 'user', 'deck', 'turn', 'opponent'];
const CROSSES = ['none', 'opponent', 'user', 'deck'];
const SORTS = ['rate', 'n', 'name'];
const TURNS = ['play', 'draw'];

export const emptyFilters = () => ({
  users: null, decks: null, turn: null, opponents: null,
  split: 'none', cross: 'opponent', sort: 'rate',
});

const turnOf = r => r.scenario ? (r.scenario.onPlay ? 'play' : 'draw') : 'unknown';
const opponentOf = r => r.opponent ? r.opponent.type : 'none';
const userOf = r => r.userName ?? ('anon:' + r.userId);

// deckToken 是一个 deckId -> 短令牌 的函数（见 src/deck.mjs 的 fnv1a）。
export function applyFilters(records, filters, deckToken) {
  const inSet = (list, value) => list === null || list.includes(value);
  return records.filter(r =>
    inSet(filters.users, userOf(r)) &&
    inSet(filters.decks, deckToken(r.deckId)) &&
    (filters.turn === null || turnOf(r) === filters.turn) &&
    inSet(filters.opponents, opponentOf(r)));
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
