import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wilson, diffCI, probit, bonferroniZ, sortDisagreements, disagreementRates, RATING_SPREAD_MIN, mergeRecords, groupKeys, statistics, aggregate, crosstab, disagreements } from '../server/stats-core.mjs';

const pct = x => Number((x * 100).toFixed(1));
const load = name => readFileSync(new URL(`./fixtures/${name}.jsonl`, import.meta.url), 'utf8')
  .split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s));
const FULL = load('decisions'), SUBSET = load('decisions-subset');

test('wilson 区间：边界与已知值', () => {
  assert.equal(wilson(0, 0), null);
  const a = wilson(0, 1);
  assert.equal(a.p, 0);
  assert.equal(pct(a.lo), 0);
  assert.equal(pct(a.hi), 79.3);
  const b = wilson(1, 1);
  assert.equal(pct(b.lo), 20.7);
  assert.equal(pct(b.hi), 100);
  const c = wilson(221, 438);
  assert.equal(pct(c.lo), 45.8);
  assert.equal(pct(c.hi), 55.1);
  const d = wilson(6, 8);
  assert.equal(pct(d.lo), 40.9);
  assert.equal(pct(d.hi), 92.9);
  assert.ok(wilson(0, 100).lo === 0 && wilson(100, 100).hi === 1, '区间必须被夹在 [0,1]');
  for (const bad of [[-1, 5], [6, 5], [1.5, 5], [1, 2.5]]) assert.throws(() => wilson(...bad));
});

test('wilson 区间宽度随样本量收窄', () => {
  const wide = wilson(6, 8), narrow = wilson(180, 368);
  assert.ok((wide.hi - wide.lo) > (narrow.hi - narrow.lo) * 4);
});

test('diffCI：先后手全量向量与退化情形', () => {
  const d = diffCI(132, 233, 89, 205);
  assert.equal(pct(d.diff), 13.2);
  assert.equal(pct(d.lo), 3.9);
  assert.equal(pct(d.hi), 22.5);
  assert.equal(Number(d.z.toFixed(4)), 2.7893);
  assert.equal(diffCI(1, 0, 1, 5), null);
  assert.equal(diffCI(1, 5, 1, 0), null);
  // se 为 0 时正态近似失效，z 必须是 null 而不是 Infinity
  const degenerate = diffCI(5, 5, 0, 8);
  assert.equal(degenerate.se, 0);
  assert.equal(degenerate.z, null);
});

test('probit 与 bonferroniZ', () => {
  assert.equal(Number(probit(0.975).toFixed(6)), 1.959964);
  assert.equal(Number(probit(0.5).toFixed(6)), 0);
  assert.equal(Number(bonferroniZ(1).toFixed(6)), 1.959964);
  assert.equal(Number(bonferroniZ(15).toFixed(6)), 2.935199);
  assert.equal(Number(bonferroniZ(30).toFixed(6)), 3.143980);
  assert.equal(Number(bonferroniZ(1, 0.01).toFixed(6)), 2.575829);
  assert.ok(bonferroniZ(15) > bonferroniZ(1), '校正必须提高门槛');
  for (const bad of [0, -1, 1.5]) assert.throws(() => bonferroniZ(bad));
  for (const bad of [0, 1, -0.1, 1.1]) assert.throws(() => probit(bad));
});

test('Devoted Druid 未通过 15 组校正，Simic Neoform 的近似已失效', () => {
  const druid = diffCI(13, 15, 8, 15);
  assert.equal(pct(druid.diff), 33.3);
  assert.ok(Math.abs(druid.z) < bonferroniZ(15), '未校正显著但校正后应出局');
  const simic = diffCI(4, 5, 1, 8);
  assert.ok(simic.hi > 1, '上界溢出 100% 即为正态近似失效的信号');
});

test('fixture 锁住已知统计量', () => {
  assert.equal(FULL.length, 438);
  assert.equal(SUBSET.length, 368);
  const s = statistics(FULL);
  assert.equal(s.total, 438);
  assert.equal(s.keep, 221);
  assert.equal(s.mulligan, 217);
  assert.deepEqual(s.stars, [6, 27, 78, 77, 32]);
  assert.equal(s.unrated, 1);
  assert.equal(s.rated, 220);
  assert.equal(Number(s.average.toFixed(4)), 3.4636);
  assert.equal(s.median, 3);
});

test('mergeRecords：子集合并不产生重复，且与顺序无关', () => {
  assert.equal(mergeRecords([FULL]).length, 438);
  assert.equal(mergeRecords([FULL, SUBSET]).length, 438);
  assert.equal(mergeRecords([SUBSET, FULL]).length, 438);
  assert.equal(mergeRecords([SUBSET, SUBSET]).length, 368);
  assert.equal(mergeRecords([]).length, 0);
  assert.deepEqual(statistics(mergeRecords([FULL, SUBSET])), statistics(FULL));
});

test('mergeRecords：同 id 取 updatedAt 较新者，相等时保留先加入的', () => {
  const base = FULL[0];
  const older = { ...base, decision: 'M', rating: null, updatedAt: '2020-01-01T00:00:00.000Z' };
  const newer = { ...base, decision: 'K', rating: 5, updatedAt: '2030-01-01T00:00:00.000Z' };
  assert.equal(mergeRecords([[older], [newer]])[0].decision, 'K');
  assert.equal(mergeRecords([[newer], [older]])[0].decision, 'K');
  const tieA = { ...base, decision: 'K', rating: 1 }, tieB = { ...base, decision: 'M', rating: null };
  assert.equal(mergeRecords([[tieA], [tieB]])[0].rating, 1);
});

test('mergeRecords：不同 id 但同一自然键时也去重', () => {
  const base = FULL.find(r => r.opponent);
  const twin = { ...base, id: '11111111-1111-4111-8111-111111111111', updatedAt: '2030-01-01T00:00:00.000Z', decision: 'M', rating: null };
  const merged = mergeRecords([[base], [twin]]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].decision, 'M');
  // 换一个用户就不再是同一自然键
  const otherUser = { ...twin, userId: '22222222-2222-4222-8222-222222222222', userName: 'UX' };
  assert.equal(mergeRecords([[base], [otherUser]]).length, 2);
});

test('groupKeys：四个维度的分组令牌，v2 记录不被丢弃', () => {
  const counts = k => { const m = new Map(); for (const r of FULL) m.set(k(r), (m.get(k(r)) || 0) + 1); return m; };
  assert.deepEqual([...counts(groupKeys.user).values()].sort((a, b) => b - a), [368, 36, 22, 8, 2, 1, 1]);
  assert.deepEqual([...counts(groupKeys.deck).values()].sort((a, b) => b - a), [367, 68, 2, 1]);
  const turn = counts(groupKeys.turn);
  assert.equal(turn.get('play'), 233);
  assert.equal(turn.get('draw'), 205);
  assert.equal(turn.get('unknown'), undefined);
  const opp = counts(groupKeys.opponent);
  assert.equal(opp.get('none'), 24, 'v2 记录必须落进 none 组而不是被丢弃');
  assert.equal(opp.size, 16, '15 种对手类型 + none');
  assert.equal([...opp.values()].reduce((a, b) => a + b, 0), 438, '分组不得丢记录');
});

test('aggregate：按用户分面，附 Wilson 区间', () => {
  const rows = aggregate(FULL, groupKeys.user);
  assert.equal(rows.length, 7);
  assert.equal(rows.reduce((n, r) => n + r.total, 0), 438);
  const big = rows.find(r => r.total === 368);
  assert.equal(big.keep, 180);
  assert.equal(pct(big.ci.lo), 43.8);
  assert.equal(pct(big.ci.hi), 54.0);
  const tiny = rows.find(r => r.total === 1);
  assert.ok(tiny.ci.hi - tiny.ci.lo > 0.7, 'n=1 的区间必须极宽');
  assert.equal(aggregate([], groupKeys.user).length, 0);
});

test('aggregate：按先后手分面复现全量向量', () => {
  const rows = aggregate(FULL, groupKeys.turn);
  const play = rows.find(r => r.key === 'play'), draw = rows.find(r => r.key === 'draw');
  assert.equal(play.total, 233); assert.equal(play.keep, 132);
  assert.equal(draw.total, 205); assert.equal(draw.keep, 89);
  const d = diffCI(play.keep, play.total, draw.keep, draw.total);
  assert.equal(pct(d.diff), 13.2);
  assert.ok(d.lo > 0, '全量数据下先手优势的区间不含 0');
});

test('crosstab：对手类型 × 先后手', () => {
  const rows = crosstab(FULL, groupKeys.opponent, groupKeys.turn, ['play', 'draw']);
  assert.equal(rows.length, 16, '15 种对手类型 + none');
  for (const r of rows) assert.equal(r.cells.length, 2, 'cells 必须与 columns 等长同序');
  const total = rows.reduce((n, r) => n + r.cells.reduce((m, c) => m + c.total, 0), 0);
  assert.equal(total, 438, '交叉不得丢记录');
  const druid = rows.find(r => r.key === 'Devoted Druid Combo');
  assert.equal(druid.cells[0].total, 15); assert.equal(druid.cells[0].keep, 13);
  assert.equal(druid.cells[1].total, 15); assert.equal(druid.cells[1].keep, 8);
  assert.equal(pct(druid.diff.diff), 33.3);
  assert.ok(Math.abs(druid.diff.z) < bonferroniZ(15), 'Bonferroni 校正后不显著');
});

test('crosstab：缺失格为 total 0 且 ci null，diff 也为 null', () => {
  const one = [FULL.find(r => r.scenario.onPlay === true && r.opponent)];
  const rows = crosstab(one, groupKeys.opponent, groupKeys.turn, ['play', 'draw']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cells[0].total, 1);
  assert.equal(rows[0].cells[1].total, 0);
  assert.equal(rows[0].cells[1].ci, null);
  assert.equal(rows[0].diff, null, '任一格为空时不得给出差值');
  const three = crosstab(FULL, groupKeys.turn, groupKeys.user, ['U1', 'U2', 'U3']);
  assert.equal(three[0].diff, null, '列数不为 2 时不计算差值');
});

test('disagreements：真实数据的重叠手牌与分歧手牌数量', () => {
  const rows = disagreements(FULL);
  assert.equal(rows.length, 36, '严格场景键下有 36 组被 ≥2 人做过');
  const loose = disagreements(FULL, { ignoreOpponent: true });
  assert.equal(loose.length, 35, '忽略对手集合差异后合并为 35 组');
  assert.ok(rows.every(r => r.users >= 2));
  assert.equal(disagreements(FULL, { minUsers: 99 }).length, 0);
});

test('disagreements：两种分歧各自的定义', () => {
  const rows = disagreements(FULL);
  for (const r of rows) {
    // 决策分歧
    assert.equal(Number(r.dissent.toFixed(10)), Number((2 * Math.min(r.keep, r.mulligan) / r.total).toFixed(10)));
    assert.ok(r.dissent >= 0 && r.dissent <= 1);
    // 评分分歧：只在有两个以上已评分 Keep 时可算
    const stars = r.records.filter(x => x.decision === 'K' && x.rating !== null).map(x => x.rating);
    assert.equal(r.ratedKeeps, stars.length);
    if (stars.length >= 2) {
      assert.equal(r.ratingSpread, Math.max(...stars) - Math.min(...stars));
      assert.deepEqual(r.ratingRange, [Math.min(...stars), Math.max(...stars)]);
    } else {
      assert.equal(r.ratingSpread, null, '不足两个已评分 Keep 时评分极差不可算');
    }
  }
  assert.ok(rows.some(r => r.dissent > 0) && rows.some(r => r.ratingSpread >= RATING_SPREAD_MIN));
});

test('disagreements：两种分歧覆盖的是不同手牌', () => {
  const rows = disagreements(FULL);
  const both = rows.filter(r => r.dissent > 0 && r.ratingSpread !== null && r.ratingSpread >= RATING_SPREAD_MIN);
  // 一手牌若 K/M 分裂，选调度的人不留评分，就凑不够两个已评分 Keep——
  // 这不是巧合而是结构性的，所以两个率不能相加。
  assert.equal(both.length, 0);
});

test('disagreementRates：两个率的分母不同', () => {
  const rows = disagreements(FULL);
  const r = disagreementRates(rows);
  assert.equal(r.overlap, 36);
  assert.equal(r.decided, 8);
  assert.equal(r.rateable, 17);
  assert.equal(r.rated, 6);
  assert.ok(r.rateable < r.overlap, '评分分歧的分母必须小于重叠手牌总数');
  assert.deepEqual(disagreementRates([]), { overlap: 0, decided: 0, rateable: 0, rated: 0 });
});

test('sortDisagreements：四种排序，默认让两类分歧都浮到顶部', () => {
  const rows = disagreements(FULL);
  const dissent = sortDisagreements(rows, 'dissent');
  for (let i = 1; i < dissent.length; i++) assert.ok(dissent[i - 1].dissent >= dissent[i].dissent);
  assert.equal(dissent[dissent.length - 1].dissent, 0, '完全一致的沉底');

  const spread = sortDisagreements(rows, 'spread');
  assert.equal(spread[0].ratingSpread, 3);
  assert.equal(spread[spread.length - 1].ratingSpread, null, '不可算的沉底');

  const users = sortDisagreements(rows, 'users');
  for (let i = 1; i < users.length; i++) assert.ok(users[i - 1].users >= users[i].users);

  // 默认 any：只按 dissent 排会把评分分歧全埋掉（它们的 dissent 恒为 0）
  const any = sortDisagreements(rows, 'any');
  const top = any.slice(0, rows.filter(r => r.dissent > 0 || r.ratingSpread >= RATING_SPREAD_MIN).length);
  assert.ok(top.every(r => r.dissent > 0 || r.ratingSpread >= RATING_SPREAD_MIN), '两类分歧都应排在完全一致的之前');
  assert.equal(sortDisagreements(rows, '不存在的模式').length, rows.length, '未知模式退回默认');
  assert.notEqual(rows, sortDisagreements(rows, 'any'), '不得原地改动入参');
});

test('disagreements：同一用户重复提交不算两个人', () => {
  const one = FULL.find(r => r.opponent);
  const twin = { ...one, id: '33333333-3333-4333-8333-333333333333', decision: one.decision === 'K' ? 'M' : 'K', rating: null };
  assert.equal(disagreements([one, twin]).length, 0, '同一 userId 不构成 ≥2 人');
  const other = { ...twin, userId: '44444444-4444-4444-8444-444444444444', userName: 'UX' };
  const rows = disagreements([one, other]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].users, 2);
  assert.equal(rows[0].dissent, 1, '一 K 一 M 即完全分歧');
  assert.equal(rows[0].sample.handKey, one.handKey);
});
