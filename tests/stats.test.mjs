import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wilson, diffCI, probit, bonferroniZ } from '../server/stats-core.mjs';

const pct = x => Number((x * 100).toFixed(1));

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
