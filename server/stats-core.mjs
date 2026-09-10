// 纯统计原语。此文件会被 Vite 打进浏览器包，因此必须保持零 import——
// 尤其不得引入任何 node: 内置模块。

// 从 server/core.mjs 原样搬入，行为未改动。
// 口径：星级各档与 unrated 的分母是全部 Keep；average / median 只计已评分的 Keep。
export function statistics(records) {
  const keep=records.filter(r=>r.decision==='K');
  const scores=keep.filter(r=>r.rating!==null).map(r=>r.rating).sort((a,b)=>a-b);
  const stars=Array.from({length:5},(_,i)=>keep.filter(r=>r.rating===i+1).length);
  return {total:records.length,keep:keep.length,mulligan:records.length-keep.length,stars,
    unrated:keep.length-scores.length,rated:scores.length,
    average:scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:null,
    median:scores.length?(scores[Math.floor((scores.length-1)/2)]+scores[Math.floor(scores.length/2)])/2:null};
}

// Wilson score 区间。比 Wald 区间在小样本和极端比例下表现好得多，
// 且天然被夹在 [0,1] 内——本项目大量分组的 n 只有个位数，这一点是必需的。
export function wilson(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n) throw Error('wilson 参数无效');
  if (n === 0) return null;
  const d = n + z * z;
  const centre = (k + z * z / 2) / d;
  const half = z / d * Math.sqrt(k * (n - k) / n + z * z / 4);
  return { p: k / n, lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

// 两个独立比例之差的 Wald 区间。
// se 为 0 时（任一组全 Keep 或全 Mulligan 且另一组亦然）正态近似失效，
// 此时 z 返回 null，调用方必须按「无法判定」处理，不得当作无穷显著。
export function diffCI(k1, n1, k2, n2, z = 1.96) {
  if (!n1 || !n2) return null;
  const p1 = k1 / n1, p2 = k2 / n2, diff = p1 - p2;
  const se = Math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2);
  return { diff, se, lo: diff - z * se, hi: diff + z * se, z: se > 0 ? diff / se : null };
}

// 标准正态分位数（Acklam 有理逼近，绝对误差 < 1.2e-9）。
// 自己实现是为了守住「零依赖」这条项目约束。
const AK_A = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
const AK_B = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
const AK_C = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
const AK_D = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
export function probit(p) {
  if (typeof p !== 'number' || !(p > 0 && p < 1)) throw Error('probit 需要 0 < p < 1');
  const low = 0.02425;
  let q, r;
  if (p < low) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((AK_C[0]*q+AK_C[1])*q+AK_C[2])*q+AK_C[3])*q+AK_C[4])*q+AK_C[5]) / ((((AK_D[0]*q+AK_D[1])*q+AK_D[2])*q+AK_D[3])*q+1);
  }
  if (p <= 1 - low) {
    q = p - 0.5; r = q * q;
    return (((((AK_A[0]*r+AK_A[1])*r+AK_A[2])*r+AK_A[3])*r+AK_A[4])*r+AK_A[5]) * q / (((((AK_B[0]*r+AK_B[1])*r+AK_B[2])*r+AK_B[3])*r+AK_B[4])*r+1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((AK_C[0]*q+AK_C[1])*q+AK_C[2])*q+AK_C[3])*q+AK_C[4])*q+AK_C[5]) / ((((AK_D[0]*q+AK_D[1])*q+AK_D[2])*q+AK_D[3])*q+1);
}

// m 次同时比较时的 z 阈值。m 取视图当前实际渲染的比较次数（交叉表中即行数），
// 折叠的行不计入。见 spec §6。
export function bonferroniZ(m, alpha = 0.05) {
  if (!Number.isInteger(m) || m < 1) throw Error('比较次数无效');
  return probit(1 - alpha / (2 * m));
}

// 一条决定的「自然键」：同一用户在同一套牌、同一手牌、同一先后手、
// 同一对手场景下只应存在一条决定。服务端 store.mjs 已用 UNIQUE 约束保证，
// 但多个数据源(服务器 + 拖入的文件)合并时必须在前端再做一次。
const naturalKey = r => JSON.stringify([
  r.deckId, r.handKey,
  r.scenario ? [r.scenario.algorithm, r.scenario.onPlay] : null,
  r.opponent ? [r.opponent.algorithm, r.opponent.setId, r.opponent.type] : null,
  r.userId,
]);

// 合并多个数据源：先按 id 去重，再按自然键去重，两轮都取 updatedAt 较新者，
// 相等时保留先加入的(即 lists 中靠前的源优先)。
//
// 注意：这与 server/store.mjs 的 import 语义故意不同。那里遇到内容冲突会
// 保留本地记录并把冲突 id 报告给用户，因为那是写库路径，必须保守；
// 这里是只读的探索视图，取新更符合直觉。改动此处前请先读 spec §5.2。
export function mergeRecords(lists) {
  const pick = (map, key, r) => {
    const prev = map.get(key);
    if (!prev || r.updatedAt > prev.updatedAt) map.set(key, r);
  };
  const byId = new Map();
  for (const list of lists) for (const r of list) pick(byId, r.id, r);
  const byNatural = new Map();
  for (const r of byId.values()) pick(byNatural, naturalKey(r), r);
  return [...byNatural.values()];
}

// 分组键函数。返回稳定的英文令牌而非中文文案——界面文案由前端映射，
// 这样这些函数可以被测试，也不会把 UI 措辞钉死在统计层。
export const groupKeys = {
  user: r => r.userName ?? ('anon:' + r.userId),
  deck: r => r.deckId,
  turn: r => r.scenario ? (r.scenario.onPlay ? 'play' : 'draw') : 'unknown',
  opponent: r => r.opponent ? r.opponent.type : 'none',
};

const bucket = (map, key) => { let a = map.get(key); if (!a) map.set(key, a = []); return a; };

// 按 keyFn 分组并对每组求统计量与 Wilson 区间。
// 键为 null/undefined 的记录会被跳过。分组键函数在合法记录上返回稳定令牌（见 groupKeys）。
// 注意 groupKeys.deck 直接透传 deckId，不像 user/turn/opponent 有兜底，因此依赖调用方保证
// deckId 是字符串：服务端由 DB NOT NULL 约束保证，拖入的本地文件由前端入口解析（parseJsonl）
// 拒收 typeof r.deckId !== 'string' 的行。
export function aggregate(records, keyFn, z = 1.96) {
  const groups = new Map();
  for (const r of records) {
    const k = keyFn(r);
    if (k === undefined || k === null) continue;
    bucket(groups, k).push(r);
  }
  return [...groups].map(([key, sub]) => {
    const s = statistics(sub);
    return { key, records: sub, ...s, ci: wilson(s.keep, s.total, z) };
  });
}

// 二维交叉。columns 显式给出，因此 cells 与 columns 等长同序，
// 缺失的格子是真实的空组（total 0）而不是数组里的洞——渲染层可以直接按位取。
// 恰好两列时给出两格之差的区间；其他列数不计算差值，避免暗示某种默认配对。
// 注意：colKeyFn 返回值不在 columns 里的记录会被整体跳过（既不建行也不计入任何计数），
// 因此传入不完整的 columns 会静默丢数据。
export function crosstab(records, rowKeyFn, colKeyFn, columns, z = 1.96) {
  const rows = new Map();
  for (const r of records) {
    const rk = rowKeyFn(r), ck = colKeyFn(r);
    if (rk == null || ck == null || !columns.includes(ck)) continue;
    bucket(rows, rk).push([ck, r]);
  }
  return [...rows].map(([key, pairs]) => {
    const cells = columns.map(col => {
      const sub = pairs.filter(([c]) => c === col).map(([, r]) => r);
      const s = statistics(sub);
      return { col, ...s, ci: wilson(s.keep, s.total, z) };
    });
    const diff = (columns.length === 2 && cells[0].total && cells[1].total)
      ? diffCI(cells[0].keep, cells[0].total, cells[1].keep, cells[1].total, z)
      : null;
    return { key, cells, diff };
  });
}

// 场景键：同一套牌、同一手牌组合、同一先后手、同一对手。
// 与 naturalKey 的区别是不含 userId——这里正是要把不同用户聚到一起。
const sceneKey = (r, ignoreOpponent) => JSON.stringify([
  r.deckId, r.handKey,
  r.scenario ? [r.scenario.algorithm, r.scenario.onPlay] : null,
  ignoreOpponent ? null : (r.opponent ? [r.opponent.algorithm, r.opponent.setId, r.opponent.type] : null),
]);

// 找出被 minUsers 个以上不同用户评价过的同一手牌场景。
// dissent = 2 * min(K, M) / n，取值 [0, 1]：一致为 0，五五开为 1。
// ignoreOpponent 用于把「开了对手集合」与「没开」的同一手牌记录放在一起比。
// 极差 ≥ 这个星数才算「评分分歧」。极差 1 是相邻星级，算不上分歧。
export const RATING_SPREAD_MIN = 2;

// 找出被 minUsers 个以上不同用户评价过的同一手牌场景。
// 两种分歧分别度量、互不换算：
//   dissent      决策分歧 = 2 * min(K, M) / n，[0,1]，一致为 0、五五开为 1
//   ratingSpread 评分分歧 = 已评分 Keep 的星级极差 (max - min)，不足两个已评分 Keep 时为 null
// 实测这两者覆盖的手牌几乎不重合：一手牌若 K/M 分裂，选 M 的人不留评分，
// 就凑不够两个已评分 Keep。所以不能合成一个数，必须分开报。
export function disagreements(records, { minUsers = 2, ignoreOpponent = false } = {}) {
  const groups = new Map();
  for (const r of records) bucket(groups, sceneKey(r, ignoreOpponent)).push(r);
  return [...groups.values()]
    .map(sub => ({ sub, users: new Set(sub.map(r => r.userId)).size }))
    .filter(g => g.users >= minUsers)
    .map(({ sub, users }) => {
      const s = statistics(sub);
      const stars = sub.filter(r => r.decision === 'K' && r.rating !== null).map(r => r.rating);
      return {
        records: sub, sample: sub[0], ...s, users,
        dissent: s.total ? 2 * Math.min(s.keep, s.mulligan) / s.total : 0,
        ratedKeeps: stars.length,
        ratingSpread: stars.length >= 2 ? Math.max(...stars) - Math.min(...stars) : null,
        ratingRange: stars.length ? [Math.min(...stars), Math.max(...stars)] : null,
      };
    });
}

// 榜单排序。'any' 是默认：让任一种分歧都浮到顶部、完全一致的沉底。
// max() 只用于排序，不作为对外报告的指标——两个分母不同的量相加在统计上站不住脚。
export function sortDisagreements(rows, mode = 'any') {
  const strength = r => Math.max(r.dissent, (r.ratingSpread ?? 0) / 4);
  const by = {
    any: (a, b) => strength(b) - strength(a) || b.total - a.total,
    dissent: (a, b) => b.dissent - a.dissent || b.total - a.total,
    spread: (a, b) => (b.ratingSpread ?? -1) - (a.ratingSpread ?? -1) || b.total - a.total,
    users: (a, b) => b.users - a.users || b.total - a.total,
  };
  return [...rows].sort(by[mode] || by.any);
}

// 榜单层面的两个分歧率。分母不同，必须一起给出，否则会被当成同一批手牌的两个比例。
export function disagreementRates(rows) {
  const rateable = rows.filter(r => r.ratingSpread !== null);
  return {
    overlap: rows.length,
    decided: rows.filter(r => r.dissent > 0).length,
    rateable: rateable.length,
    rated: rateable.filter(r => r.ratingSpread >= RATING_SPREAD_MIN).length,
  };
}
