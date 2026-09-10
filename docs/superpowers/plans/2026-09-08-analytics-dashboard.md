# K/M 分析控制台 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 K/M 起手决策实验室增加独立的分析控制台页面 `/analytics.html`，把已收集的决定数据变成可筛选、可分面对比、带统计不确定性的可视化视图。

**Architecture:** 纯统计逻辑放在零依赖的 `server/stats-core.mjs`，同时被 Node 测试与浏览器前端使用；分析页是 Vite 多页构建的第二个入口，启动时一次性拉取 `/api/export` 全量 JSONL，之后所有筛选、分组、交叉、置信区间都在浏览器内存中计算。服务端运行时逻辑零改动。

**Tech Stack:** Node ESM（无运行时依赖）、TypeScript + Vite（仅构建期）、`node --test`、纯 CSS/HTML 图形（不使用 SVG）。

**Spec:** `docs/superpowers/specs/2026-09-08-analytics-dashboard-design.md`

## Global Constraints

- **生产运行零 npm 依赖**：不得新增任何 `dependencies`。`devDependencies` 保持只有 `typescript` 与 `vite`。
- **Node ≥ 22.18.0**（`package.json` 的 `engines`）。
- **`server/stats-core.mjs` 必须零 import**：不得出现任何 `import` 语句，尤其不得引入 `node:` 内置模块——它会被 Vite 打进浏览器包。
- **不得修改任何哈希、编码或校验逻辑**：`server/core.mjs` 的 `canonical` / `parseDeck` / `encodeDeck` / `decodeDeck` / `draw` / `drawScenario` / `decisionKey` / `handKey`，以及 `server/opponents.mjs`、`server/users.mjs`、`server/store.mjs` 的全部内容。本计划对 `server/core.mjs` 的唯一改动是把 `statistics()` 搬出并 re-export。
- **图形一律用 CSS + HTML**，不使用 SVG（Spec §7.1）。
- **所有用户可见的插值必须转义**，复用与 `src/app.ts:26` 同款的 `esc()`。
- **渲染函数不得在 `finally` 块中调用**（Spec §8）。
- **界面文案使用中文**，与仓库现有 UI 和文档一致。
- 每个 Task 结束前必须 `npm test` 全绿。涉及构建产物的 Task 还需 `npm run build` 成功。

## File Structure

新建：

| 文件 | 职责 |
| --- | --- |
| `server/stats-core.mjs` | 纯统计原语。零 import。被 Node 测试与浏览器共用 |
| `src/deck.mjs` | `km1.` / `kmo1.` 前端解码 + FNV-1a 令牌。只用 `atob` / `TextDecoder`（Node 与浏览器都有），因此可被 `node --test` 直接测试 |
| `src/data.ts` | 数据源管理：拉取、解析、合并、当前数据集状态 |
| `src/filters.mjs` | 筛选状态、应用筛选、数据集描述、URL hash 编解码。纯函数，可被 `node --test` 覆盖 |
| `src/render.mjs` | 纯函数：聚合结果 → HTML 字符串。无 DOM 查询、无状态，可被 `node --test` 覆盖 |
| `src/analytics.ts` | 页面入口：DOM 挂载、事件绑定、按模块局部渲染 |
| `src/analytics.css` | 分析页样式 |
| `analytics.html` | 分析页骨架 |
| `tests/stats.test.mjs` | `server/stats-core.mjs` 单测 |
| `tests/deck.test.mjs` | `src/deck.mjs` 单测 |
| `tests/filters.test.mjs` | `src/filters.mjs` 单测 |
| `tests/render.test.mjs` | `src/render.mjs` 单测 |
| `tests/fixtures/decisions.jsonl` | 匿名化真实数据切片，作为固定向量 |
| `scripts/make-fixture.mjs` | 从真实导出生成匿名 fixture 的一次性脚本 |

修改：

| 文件 | 改动 |
| --- | --- |
| `server/core.mjs` | 移出 `statistics()`，改为 re-export |
| `vite.config.ts` | 增加多页 input |
| `tsconfig.json` | 增加 `allowJs: true` |
| `src/app.ts` | 主页增加分析页入口链接 |
| `tests/browser-check.mjs` | 追加分析页烟测 |

**与 Spec §4.1 的偏离**：Spec 写的是 `src/deck.ts` / `src/filters.ts` / `src/render.ts`，本计划一律改为 `.mjs`。原因：`npm test` 是 `node --test tests/*.test.mjs`，无法 import `.ts`，而这三个模块都是纯函数，正是本仓库最看重测试覆盖的那一类代码（对照 `server/core.mjs`）。它们只依赖 `atob` / `TextDecoder` 等 Node 与浏览器共有的全局，写成 `.mjs` 即可直接被测试；`allowJs: true` 保证 `.ts` 侧仍能正常 import。只有真正需要 DOM 与 `fetch` 的 `src/data.ts` 与 `src/analytics.ts` 保持 `.ts`。

---

### Task 1: 多页构建脚手架与假设验证

Spec §4.3 的两个假设必须先验证。本 Task 的交付物是「一个能被现有服务端正确服务、且成功从 `.ts` import 了 `server/*.mjs` 的空白分析页」。

**Files:**
- Create: `analytics.html`
- Create: `src/analytics.ts`
- Create: `src/analytics.css`
- Create: `server/stats-core.mjs`
- Modify: `vite.config.ts`
- Modify: `tsconfig.json`

**Interfaces:**
- Consumes: 无
- Produces: `server/stats-core.mjs` 导出 `ping(): string`（临时探针，Task 2 删除）

- [ ] **Step 1: 安装依赖**

```bash
npm install
```

预期：`node_modules/` 出现，无报错。

- [ ] **Step 2: 确认现有测试基线全绿**

```bash
npm test
```

预期：`pass 15`、`fail 0`。若此处已有失败，先停下报告，不要继续。

- [ ] **Step 3: 创建零依赖探针模块**

`server/stats-core.mjs`：

```js
// 纯统计原语。此文件会被 Vite 打进浏览器包，因此必须保持零 import——
// 尤其不得引入任何 node: 内置模块。
export const ping = () => 'stats-core';
```

- [ ] **Step 4: 创建分析页骨架**

`analytics.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="K or M 分析控制台" />
    <title>K or M · 分析控制台</title>
  </head>
  <body>
    <div id="analytics"></div>
    <script type="module" src="/src/analytics.ts"></script>
  </body>
</html>
```

`src/analytics.css`：

```css
#analytics { max-width: 1080px; margin: 0 auto; padding: 1rem; }
```

`src/analytics.ts`：

```ts
import './analytics.css';
import { ping } from '../server/stats-core.mjs';
document.querySelector<HTMLDivElement>('#analytics')!.textContent = '分析控制台 · ' + ping();
```

- [ ] **Step 5: 打开多页构建与 allowJs**

`vite.config.ts` 整体替换为：

```ts
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        analytics: resolve(__dirname, 'analytics.html'),
      },
    },
  },
});
```

`tsconfig.json` 的 `compilerOptions` 中增加一行 `"allowJs": true,`（放在 `"strict": true` 之前）。

- [ ] **Step 6: 验证假设 1 与 2**

```bash
npm run build
ls -la dist/analytics.html
```

预期：`tsc` 无错（这验证了假设 2 的类型检查侧），`vite build` 成功，`dist/analytics.html` 存在。

**若 `tsc` 报「Could not find a declaration file for module '../server/stats-core.mjs'」**：确认 `allowJs: true` 已生效；仍失败则按 Spec §4.3 退路，把 `server/stats-core.mjs` 改放为 `src/stats.mjs`，并在后续所有 Task 中相应替换路径，同时在计划文件顶部记一笔。

- [ ] **Step 7: 验证静态路由能服务分析页**

```bash
PORT=3399 node server/index.mjs &
sleep 1
curl -sf -o /dev/null -w '%{http_code} %{content_type}\n' http://127.0.0.1:3399/analytics.html
curl -sf http://127.0.0.1:3399/analytics.html | grep -c 'analytics'
kill %1
```

预期：`200 text/html; charset=utf-8`，grep 计数 ≥ 1。

- [ ] **Step 8: 提交**

```bash
git add analytics.html src/analytics.ts src/analytics.css server/stats-core.mjs vite.config.ts tsconfig.json
git commit -m "feat(analytics): 多页构建脚手架与分析页入口"
```

---

### Task 2: 搬迁 statistics() 到 stats-core.mjs

**Files:**
- Modify: `server/stats-core.mjs`
- Modify: `server/core.mjs:73-81`

**Interfaces:**
- Consumes: 无
- Produces: `statistics(records) -> {total, keep, mulligan, stars, unrated, rated, average, median}`，从 `server/stats-core.mjs` 与 `server/core.mjs` 两处都可 import

- [ ] **Step 1: 把 statistics() 逐字搬入 stats-core.mjs**

`server/stats-core.mjs` 整体替换为（删除 Task 1 的 `ping` 探针）：

```js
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
```

- [ ] **Step 2: core.mjs 改为 re-export**

`server/core.mjs` 中删除第 73-81 行的整个 `statistics` 函数定义，在文件末尾加入：

```js
export { statistics } from './stats-core.mjs';
```

- [ ] **Step 3: 运行现有测试确认零回归**

```bash
npm test
```

预期：`pass 15`、`fail 0`。`tests/core.test.mjs` 中的 `statistics exclude skipped ratings from mean and median` 仍从 `../server/core.mjs` import，必须依旧通过——这正是 re-export 有效的证据。

- [ ] **Step 4: 确认前端仍可构建**

```bash
npm run build
```

预期：成功。

- [ ] **Step 5: 提交**

```bash
git add server/core.mjs server/stats-core.mjs
git commit -m "refactor: statistics() 移入零依赖 stats-core，core.mjs 改为 re-export"
```

---

### Task 3: Wilson 区间、差值区间、Bonferroni 阈值

**Files:**
- Modify: `server/stats-core.mjs`
- Create: `tests/stats.test.mjs`

**Interfaces:**
- Consumes: `statistics` (Task 2)
- Produces:
  - `wilson(k, n, z = 1.96) -> {p, lo, hi} | null`（比例为 0..1 小数）
  - `diffCI(k1, n1, k2, n2, z = 1.96) -> {diff, se, lo, hi, z} | null`（`z` 在 `se === 0` 时为 `null`）
  - `probit(p) -> number`
  - `bonferroniZ(m, alpha = 0.05) -> number`

- [ ] **Step 1: 写失败的测试**

创建 `tests/stats.test.mjs`：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/stats.test.mjs
```

预期：FAIL，报 `wilson is not a function` 一类的错误。

- [ ] **Step 3: 实现**

在 `server/stats-core.mjs` 末尾追加：

```js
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
```

- [ ] **Step 4: 运行测试确认通过**

```bash
npm test
```

预期：`pass 20`、`fail 0`（原 15 个 + 新增 5 个）。

- [ ] **Step 5: 提交**

```bash
git add server/stats-core.mjs tests/stats.test.mjs
git commit -m "feat(stats): Wilson 区间、差值区间与 Bonferroni 阈值"
```

---

### Task 4: 固定向量与多源合并去重

**Files:**
- Create: `scripts/make-fixture.mjs`
- Create: `tests/fixtures/decisions.jsonl`（由脚本生成后提交）
- Create: `tests/fixtures/decisions-subset.jsonl`（同上）
- Modify: `server/stats-core.mjs`
- Modify: `tests/stats.test.mjs`

**Interfaces:**
- Consumes: `statistics` (Task 2)
- Produces: `mergeRecords(lists) -> records[]`，`groupKeys` 对象（`user` / `deck` / `turn` / `opponent` 四个键函数）

- [ ] **Step 1: 写 fixture 生成脚本**

创建 `scripts/make-fixture.mjs`：

```js
// 一次性脚本：从真实 JSONL 导出生成匿名化的测试 fixture。
// 用法：node scripts/make-fixture.mjs <源1> <目标1> [<源2> <目标2> ...]
// 多组源/目标共享同一套匿名映射，因此跨文件的记录关系（子集、重叠）得以保留。
//
// 匿名化：userName -> U1..Un（按首次出现顺序），userId -> 合成 UUID，
// deckId -> km1.DECK<n>，opponent.setId -> kmo1.SET<n>，丢弃 hand 与 instanceId。
// 所有统计数值完全不变——聚合只依赖 decision / rating / scenario / opponent /
// userId / deckId / handKey，这些要么原样保留，要么只做一对一改名。
// 生成物需要提交到仓库；此脚本只在需要重新生成时运行。
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (!args.length || args.length % 2) { console.error('用法: node scripts/make-fixture.mjs <源> <目标> [...]'); process.exit(1); }
const users = new Map(), decks = new Map(), sets = new Map();
const idx = (map, key) => { if (!map.has(key)) map.set(key, map.size + 1); return map.get(key); };
const uuidFor = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
for (let i = 0; i < args.length; i += 2) {
  const rows = readFileSync(args[i], 'utf8').split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s));
  const out = rows.map(r => {
    const ui = idx(users, r.userId);
    const rec = { v: r.v, id: r.id, userId: uuidFor(ui) };
    if (r.userName !== undefined) rec.userName = 'U' + ui;
    rec.deckId = 'km1.DECK' + idx(decks, r.deckId);
    rec.handKey = r.handKey;
    rec.decision = r.decision;
    rec.rating = r.rating;
    rec.scenario = r.scenario ?? null;
    if (r.opponent) rec.opponent = { algorithm: r.opponent.algorithm, setId: 'kmo1.SET' + idx(sets, r.opponent.setId), type: r.opponent.type };
    rec.createdAt = r.createdAt;
    rec.updatedAt = r.updatedAt;
    return rec;
  });
  writeFileSync(args[i + 1], out.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.error(`${args[i]} -> ${args[i + 1]}: ${out.length} 条`);
}
console.error(`用户 ${users.size} · 套牌 ${decks.size} · 对手集合 ${sets.size}`);
```

- [ ] **Step 2: 生成 fixture**

```bash
mkdir -p tests/fixtures
node scripts/make-fixture.mjs \
  ~/Downloads/k-or-m.jsonl tests/fixtures/decisions.jsonl \
  ~/Downloads/k-or-m-2.jsonl tests/fixtures/decisions-subset.jsonl
wc -l tests/fixtures/*.jsonl
```

预期 stderr：`438 条`、`368 条`、`用户 7 · 套牌 4 · 对手集合 1`。

若 `~/Downloads/` 下没有这两个文件，从任一运行中的部署导出替代数据，然后**据实修正下一步测试中的所有期望值**——不要让期望值与 fixture 脱节。

- [ ] **Step 3: 写失败的测试**

在 `tests/stats.test.mjs` 顶部的 import 中加入 `mergeRecords, groupKeys, statistics`，并在文件头部加入 fixture 载入：

```js
import { readFileSync } from 'node:fs';
const load = name => readFileSync(new URL(`./fixtures/${name}.jsonl`, import.meta.url), 'utf8')
  .split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s));
const FULL = load('decisions'), SUBSET = load('decisions-subset');
```

在文件末尾追加：

```js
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
```

- [ ] **Step 4: 运行测试确认失败**

```bash
node --test tests/stats.test.mjs
```

预期：FAIL，报 `mergeRecords is not a function`。

- [ ] **Step 5: 实现**

在 `server/stats-core.mjs` 末尾追加：

```js
// 一条决定的「自然键」：同一用户在同一套牌、同一手牌、同一先后手、
// 同一对手场景下只应存在一条决定。服务端 store.mjs 已用 UNIQUE 约束保证，
// 但多个数据源（服务器 + 拖入的文件）合并时必须在前端再做一次。
const naturalKey = r => JSON.stringify([
  r.deckId, r.handKey,
  r.scenario ? [r.scenario.algorithm, r.scenario.onPlay] : null,
  r.opponent ? [r.opponent.algorithm, r.opponent.setId, r.opponent.type] : null,
  r.userId,
]);

// 合并多个数据源：先按 id 去重，再按自然键去重，两轮都取 updatedAt 较新者，
// 相等时保留先加入的（即 lists 中靠前的源优先）。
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
```

- [ ] **Step 6: 运行测试确认通过**

```bash
npm test
```

预期：`pass 25`、`fail 0`。

- [ ] **Step 7: 提交**

```bash
git add scripts/make-fixture.mjs tests/fixtures server/stats-core.mjs tests/stats.test.mjs
git commit -m "feat(stats): 多源合并去重与分组键，附匿名真实数据固定向量"
```

---

### Task 5: 分面聚合与交叉表

**Files:**
- Modify: `server/stats-core.mjs`
- Modify: `tests/stats.test.mjs`

**Interfaces:**
- Consumes: `statistics`, `wilson`, `diffCI`, `groupKeys` (Tasks 2-4)
- Produces:
  - `aggregate(records, keyFn, z = 1.96) -> [{key, records, total, keep, mulligan, stars, unrated, rated, average, median, ci}]`
  - `crosstab(records, rowKeyFn, colKeyFn, columns, z = 1.96) -> [{key, cells, diff}]`，`cells` 与 `columns` 等长同序，缺失格为 `total: 0` 且 `ci: null`；`columns.length === 2` 时 `diff` 是 `diffCI(cells[0], cells[1])`，否则为 `null`

- [ ] **Step 1: 写失败的测试**

在 `tests/stats.test.mjs` 的 import 中加入 `aggregate, crosstab`，文件末尾追加：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/stats.test.mjs
```

预期：FAIL，报 `aggregate is not a function`。

- [ ] **Step 3: 实现**

在 `server/stats-core.mjs` 末尾追加：

```js
const bucket = (map, key) => { let a = map.get(key); if (!a) map.set(key, a = []); return a; };

// 按 keyFn 分组并对每组求统计量与 Wilson 区间。
// 键为 undefined / null 的记录被跳过；分组键函数应当返回稳定令牌
// （见 groupKeys），因此正常路径上不会有记录被丢弃。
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
```

- [ ] **Step 4: 运行测试确认通过**

```bash
npm test
```

预期：`pass 29`、`fail 0`。

- [ ] **Step 5: 提交**

```bash
git add server/stats-core.mjs tests/stats.test.mjs
git commit -m "feat(stats): 分面聚合与二维交叉表"
```

---

### Task 6: 同手分歧榜

**Files:**
- Modify: `server/stats-core.mjs`
- Modify: `tests/stats.test.mjs`

**Interfaces:**
- Consumes: `statistics` (Task 2)
- Produces: `disagreements(records, {minUsers = 2, ignoreOpponent = false}) -> [{records, sample, total, keep, mulligan, stars, unrated, rated, average, median, users, dissent}]`，按 `dissent` 降序、同分时按 `total` 降序

- [ ] **Step 1: 写失败的测试**

在 import 中加入 `disagreements`，文件末尾追加：

```js
test('disagreements：真实数据的重叠手牌与分歧手牌数量', () => {
  const rows = disagreements(FULL);
  assert.equal(rows.length, 36, '严格场景键下有 36 组被 ≥2 人做过');
  const loose = disagreements(FULL, { ignoreOpponent: true });
  assert.equal(loose.length, 35, '忽略对手集合差异后合并为 35 组');
  assert.ok(rows.every(r => r.users >= 2));
  assert.equal(disagreements(FULL, { minUsers: 99 }).length, 0);
});

test('disagreements：分歧度定义与排序', () => {
  const rows = disagreements(FULL);
  for (const r of rows) {
    assert.equal(Number(r.dissent.toFixed(10)), Number((2 * Math.min(r.keep, r.mulligan) / r.total).toFixed(10)));
    assert.ok(r.dissent >= 0 && r.dissent <= 1);
  }
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i - 1].dissent > rows[i].dissent
      || (rows[i - 1].dissent === rows[i].dissent && rows[i - 1].total >= rows[i].total), '必须按分歧度降序、同分按人数降序');
  }
  assert.equal(rows[rows.length - 1].dissent, 0, '完全一致的组沉底');
  assert.ok(rows[0].dissent > 0, '榜首必须有分歧');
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
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/stats.test.mjs
```

预期：FAIL，报 `disagreements is not a function`。

- [ ] **Step 3: 实现**

在 `server/stats-core.mjs` 末尾追加：

```js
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
export function disagreements(records, { minUsers = 2, ignoreOpponent = false } = {}) {
  const groups = new Map();
  for (const r of records) bucket(groups, sceneKey(r, ignoreOpponent)).push(r);
  return [...groups.values()]
    .map(sub => ({ sub, users: new Set(sub.map(r => r.userId)).size }))
    .filter(g => g.users >= minUsers)
    .map(({ sub, users }) => {
      const s = statistics(sub);
      return { records: sub, sample: sub[0], ...s, users, dissent: s.total ? 2 * Math.min(s.keep, s.mulligan) / s.total : 0 };
    })
    .sort((a, b) => b.dissent - a.dissent || b.total - a.total);
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
npm test
```

预期：`pass 32`、`fail 0`。

若 `disagreements(FULL).length` 不是 36 或 `ignoreOpponent` 版不是 35，说明 fixture 与本计划所依据的数据不同——按实际值修正测试，并在提交信息中注明。

- [ ] **Step 5: 提交**

```bash
git add server/stats-core.mjs tests/stats.test.mjs
git commit -m "feat(stats): 同手分歧榜聚合"
```

---

### Task 7: 前端标识解码与 URL 令牌

**Files:**
- Create: `src/deck.mjs`
- Create: `tests/deck.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces:
  - `decodeKm(id, prefix) -> object`
  - `deckCards(id) -> [name, count][]`
  - `opponentEntries(id) -> [type, weight][]`
  - `deckSummary(id, topN = 3) -> {kinds, total, top: string[]}`
  - `fnv1a(text) -> string`（8 位十六进制）

- [ ] **Step 1: 写失败的测试**

创建 `tests/deck.test.mjs`：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/deck.test.mjs
```

预期：FAIL，找不到 `../src/deck.mjs`。

- [ ] **Step 3: 实现**

创建 `src/deck.mjs`：

```js
// km1. / kmo1. 标识的前端解码。只使用 atob 与 TextDecoder——Node 16+ 与所有
// 目标浏览器都提供这两个全局，所以本模块可以被 node --test 直接测试。
//
// 与 server/core.mjs 的 decodeDeck 有意不同：这里不做「重新编码必须逐字节相等」
// 的规范性校验。那需要与服务端完全一致的 JSON.stringify 行为，收益不抵风险；
// 分析页只是显示套牌内容，解析失败降级为「无法解析的套牌」即可。

export function decodeKm(id, prefix) {
  if (typeof id !== 'string' || !id.startsWith(prefix)) throw Error('标识前缀不匹配');
  const b64 = id.slice(prefix.length).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  const data = JSON.parse(new TextDecoder().decode(bytes));
  // 用可选链防住 payload 为 null 的情形——服务端同位置会抛未本地化的 TypeError。
  if (data?.v !== 1) throw Error('标识不是 v1 编码');
  return data;
}

export function deckCards(id) {
  const d = decodeKm(id, 'km1.');
  if (!Array.isArray(d.cards)) throw Error('套牌标识缺少卡牌列表');
  return d.cards;
}

export function opponentEntries(id) {
  const d = decodeKm(id, 'kmo1.');
  if (!Array.isArray(d.opponents)) throw Error('对手集合标识缺少类型列表');
  return d.opponents;
}

// 套牌摘要，用于筛选栏 chips 与展开视图。
export function deckSummary(id, topN = 3) {
  const cards = deckCards(id);
  const top = [...cards].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return {
    kinds: cards.length,
    total: cards.reduce((n, c) => n + c[1], 0),
    top: top.slice(0, topN).map(([name, n]) => `${name} ×${n}`),
  };
}

// FNV-1a 32 位，输出 8 位十六进制。把 deckId（约 700 字符）压成能进 URL hash 的短令牌。
// 选它而非 SHA-256 是因为生产部署是纯 HTTP，crypto.subtle 不可用。
// 该令牌只用于 URL，不在界面显示，与 server/store.mjs:59 的 sha256 短标识没有关系。
// 输入假定为 ASCII——km1. / kmo1. 标识都是 base64url。
export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
npm test
```

预期：`pass 38`、`fail 0`。

- [ ] **Step 5: 提交**

```bash
git add src/deck.mjs tests/deck.test.mjs
git commit -m "feat(analytics): 前端标识解码与 FNV-1a URL 令牌"
```

---

### Task 8: 筛选状态与 URL hash 编解码

**Files:**
- Create: `src/filters.mjs`
- Create: `tests/filters.test.mjs`

**Interfaces:**
- Consumes: `fnv1a` (Task 7)
- Produces:
  - `emptyFilters() -> {users: null, decks: null, turn: null, opponents: null, split: 'none', cross: 'opponent', sort: 'rate'}`（`null` 表示全选）
  - `applyFilters(records, filters, deckToken) -> records[]`
  - `encodeHash(filters, hasLocal) -> string`（`filters.decks` 中存的已经是令牌，无需再传转换函数）
  - `decodeHash(hash, available) -> filters`，`available = {users: Set, deckTokens: Map<token, deckId>, opponents: Set}`

- [ ] **Step 1: 写失败的测试**

创建 `tests/filters.test.mjs`：

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fnv1a } from '../src/deck.mjs';
import { emptyFilters, applyFilters, encodeHash, decodeHash } from '../src/filters.mjs';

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
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/filters.test.mjs
```

预期：FAIL，找不到 `../src/filters.mjs`。

- [ ] **Step 3: 实现**

创建 `src/filters.mjs`：

```js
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
```

- [ ] **Step 4: 运行测试确认通过**

```bash
npm test
```

预期：`pass 46`、`fail 0`。

- [ ] **Step 5: 提交**

```bash
git add src/filters.mjs tests/filters.test.mjs
git commit -m "feat(analytics): 筛选状态与 URL hash 编解码"
```

---

### Task 9: 数据集描述、页面骨架与筛选栏

渲染层写成 `src/render.mjs`（而非 `.ts`），使其能被 `node --test` 断言——这是本仓库对纯函数的既有纪律，也让后续四个模块各自拥有真实的测试循环。`src/analytics.ts` 只做 DOM 挂载与事件绑定。

**Files:**
- Modify: `src/filters.mjs`
- Modify: `tests/filters.test.mjs`
- Create: `src/render.mjs`
- Create: `tests/render.test.mjs`
- Create: `src/data.ts`
- Modify: `src/analytics.ts`
- Modify: `src/analytics.css`

**Interfaces:**
- Consumes: `applyFilters`, `emptyFilters`, `decodeHash` (Task 8)、`fnv1a`, `deckSummary` (Task 7)
- Produces:
  - `describeDataset(records, deckToken) -> {users: [{name, count}], decks: [{token, deckId, count}], opponents: [{type, count}]}`（各自按 count 降序）
  - `availableOf(desc) -> {users: Set, deckTokens: Map, opponents: Set}`
  - `esc(value) -> string`
  - `renderFilterBar(desc, filters, deckLabelOf) -> string`，`deckLabelOf: (deckId: string) => string`
  - `loadServerRecords() -> Promise<records[]>`（`src/data.ts`）

- [ ] **Step 1: 写失败的测试**

在 `tests/filters.test.mjs` 的 import 中加入 `describeDataset, availableOf`，末尾追加：

```js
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
```

创建 `tests/render.test.mjs`：

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fnv1a } from '../src/deck.mjs';
import { emptyFilters, describeDataset } from '../src/filters.mjs';
import { esc, renderFilterBar } from '../src/render.mjs';

const FULL = readFileSync(new URL('./fixtures/decisions.jsonl', import.meta.url), 'utf8')
  .split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s));
const DESC = describeDataset(FULL, fnv1a);
// 全部渲染函数统一接受 deckLabelOf(deckId)——deckId 是记录里的原始字段，
// 而 describeDataset 产出的 token 只服务于 URL，两者不可混用。
const DECK_NAMES = new Map(DESC.decks.map((d, i) => [d.deckId, '套牌 ' + String.fromCharCode(65 + i)]));
const DECK_LABEL_OF = id => DECK_NAMES.get(id) || id;

test('esc 转义全部五个危险字符', () => {
  assert.equal(esc('<script>&"\'</script>'), '&lt;script&gt;&amp;&quot;&#39;&lt;/script&gt;');
  assert.equal(esc(42), '42');
  assert.equal(esc(null), 'null');
});

test('renderFilterBar 列出全部维度取值并标记选中态', () => {
  const html = renderFilterBar(DESC, emptyFilters(), DECK_LABEL_OF);
  assert.match(html, /U1/);
  assert.match(html, /368/);
  assert.match(html, /套牌 A/);
  assert.match(html, /Izzet Prowess/);
  assert.match(html, /未指定对手/, 'none 令牌必须显示为中文文案');
  assert.equal((html.match(/data-chip-on="1"/g) || []).length, DESC.users.length + DESC.decks.length + DESC.opponents.length,
    '空筛选 = 全选，所有 chip 都应为选中态');
  const narrowed = renderFilterBar(DESC, { ...emptyFilters(), users: ['U1'] }, DECK_LABEL_OF);
  assert.equal((narrowed.match(/data-chip-on="1"/g) || []).length, 1 + DESC.decks.length + DESC.opponents.length);
});

test('renderFilterBar 转义用户名，不产生注入', () => {
  const desc = { users: [{ name: '<img src=x onerror=alert(1)>', count: 1 }], decks: [], opponents: [] };
  const html = renderFilterBar(desc, emptyFilters(), () => '');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test('renderFilterBar 显示套牌张数，且解码失败时降级而不抛出', () => {
  const good = renderFilterBar(DESC, emptyFilters(), DECK_LABEL_OF);
  assert.match(good, /张/, '套牌 chip 应显示总张数');
  const broken = { users: [], opponents: [], decks: [{ token: 'deadbeef', deckId: 'km1.@@@坏标识', count: 3 }] };
  const html = renderFilterBar(broken, emptyFilters(), () => '套牌 X');
  assert.match(html, /无法解析/);
  assert.match(html, /3 条/);
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/filters.test.mjs tests/render.test.mjs
```

预期：FAIL，`describeDataset is not a function` 与找不到 `../src/render.mjs`。

- [ ] **Step 3: 实现数据集描述**

在 `src/filters.mjs` 末尾追加：

```js
// 汇总当前数据集里每个维度真实存在的取值及其记录数，用于渲染筛选栏
// 以及校验 URL hash 里的引用。
export function describeDataset(records, deckToken) {
  const users = new Map(), decks = new Map(), opponents = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const r of records) {
    bump(users, userOf(r));
    const t = deckToken(r.deckId);
    if (!decks.has(t)) decks.set(t, { token: t, deckId: r.deckId, count: 0 });
    decks.get(t).count++;
    bump(opponents, opponentOf(r));
  }
  const desc = (m, field) => [...m].map(([k, count]) => ({ [field]: k, count })).sort((a, b) => b.count - a.count);
  return {
    users: desc(users, 'name'),
    decks: [...decks.values()].sort((a, b) => b.count - a.count),
    opponents: desc(opponents, 'type'),
  };
}

export const availableOf = desc => ({
  users: new Set(desc.users.map(u => u.name)),
  deckTokens: new Map(desc.decks.map(d => [d.token, d.deckId])),
  opponents: new Set(desc.opponents.map(o => o.type)),
});
```

- [ ] **Step 4: 实现渲染层与筛选栏**

创建 `src/render.mjs`：

```js
// 纯渲染：聚合结果 -> HTML 字符串。无 DOM 查询、无状态、无副作用，
// 因此可以被 node --test 直接断言。所有图形用 CSS + HTML，不使用 SVG（spec §7.1）。

import { deckSummary } from './deck.mjs';

export const esc = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 分组令牌 -> 中文文案。令牌由 stats-core 的 groupKeys 产生，界面措辞只在这里出现。
export const TURN_LABEL = { play: '先手', draw: '后手', unknown: '未记录先后手' };
export const opponentLabel = type => type === 'none' ? '未指定对手' : type;
export const userLabel = name => name.startsWith('anon:') ? '旧匿名 ' + name.slice(5, 13) : name;

const chip = (group, value, text, on, title = '') =>
  `<button class="chip" data-chip="${esc(group)}" data-value="${esc(value)}" data-chip-on="${on ? 1 : 0}"${
    title ? ` title="${esc(title)}"` : ''}>${esc(text)}</button>`;

// 套牌摘要解析失败不得阻断整页——降级为「无法解析」（spec §8）。
const safeSummary = deckId => { try { return deckSummary(deckId); } catch { return null; } };

const option = (value, text, current) =>
  `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(text)}</option>`;

export function renderFilterBar(desc, filters, deckLabelOf) {
  const on = (list, value) => list === null || list.includes(value);
  return `<div class="filters">
    <div class="fgroup"><span class="flabel">用户</span><div class="chips">${
      desc.users.map(u => chip('user', u.name, `${userLabel(u.name)} ${u.count}`, on(filters.users, u.name))).join('')
    }</div></div>
    <div class="fgroup"><span class="flabel">套牌</span><div class="chips">${
      desc.decks.map(d => { const sum = safeSummary(d.deckId);
        return chip('deck', d.token, `${deckLabelOf(d.deckId)} · ${sum ? sum.total + ' 张' : '无法解析'} · ${d.count} 条`,
          on(filters.decks, d.token), sum ? sum.top.join(' / ') : '套牌标识无法解析');
      }).join('')
    }</div></div>
    <div class="fgroup"><span class="flabel">对手类型</span><div class="chips">${
      desc.opponents.map(o => chip('opponent', o.type, `${opponentLabel(o.type)} ${o.count}`, on(filters.opponents, o.type))).join('')
    }</div></div>
    <div class="fgroup fcontrols">
      <label>先后手<select id="f-turn">${option('', '全部', filters.turn ?? '')}${option('play', '先手', filters.turn ?? '')}${option('draw', '后手', filters.turn ?? '')}</select></label>
      <label>拆分依据<select id="f-split">${[['none', '不拆分'], ['user', '按用户'], ['deck', '按套牌'], ['turn', '按先后手'], ['opponent', '按对手类型']].map(([v, t]) => option(v, t, filters.split)).join('')}</select></label>
      <label>排序<select id="f-sort">${[['rate', 'Keep 率'], ['n', '样本量'], ['name', '名称']].map(([v, t]) => option(v, t, filters.sort)).join('')}</select></label>
      <button id="f-reset" class="quiet">重置筛选</button>
    </div>
  </div>`;
}
```

- [ ] **Step 5: 实现数据加载与页面挂载**

创建 `src/data.ts`：

```ts
import { mergeRecords } from '../server/stats-core.mjs';

export type Record_ = {
  v: number; id: string; userId: string; userName?: string;
  deckId: string; handKey: string; decision: 'K' | 'M'; rating: number | null;
  scenario: { algorithm: string; onPlay: boolean } | null;
  opponent?: { algorithm: string; setId: string; type: string };
  createdAt: string; updatedAt: string;
};

export type Source = { name: string; records: Record_[]; local: boolean };

export function parseJsonl(text: string): { records: Record_[]; skipped: number[] } {
  const records: Record_[] = [], skipped: number[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const r = JSON.parse(line);
      if (!r || typeof r.id !== 'string' || typeof r.deckId !== 'string' || !['K', 'M'].includes(r.decision)) throw Error('字段缺失');
      records.push(r);
    } catch { skipped.push(i + 1); }
  });
  return { records, skipped };
}

export async function loadServerRecords(): Promise<Record_[]> {
  const response = await fetch('/api/export');
  if (!response.ok) throw Error(`读取部署数据失败（${response.status}）`);
  return parseJsonl(await response.text()).records;
}

export const combine = (sources: Source[]): Record_[] => mergeRecords(sources.map(s => s.records));
```

`src/analytics.ts` 整体替换为：

```ts
import './analytics.css';
import { fnv1a } from './deck.mjs';
import { emptyFilters, applyFilters, describeDataset, availableOf, decodeHash } from './filters.mjs';
import { renderFilterBar } from './render.mjs';
import { loadServerRecords, combine, type Record_, type Source } from './data';

const root = document.querySelector<HTMLDivElement>('#analytics')!;
let sources: Source[] = [];
let filters = emptyFilters();
let deckLabels = new Map<string, string>();

const dataset = () => combine(sources);

function refreshDeckLabels(desc: ReturnType<typeof describeDataset>) {
  deckLabels = new Map(desc.decks.map((d, i) => [d.token, '套牌 ' + String.fromCharCode(65 + i)]));
}

// 渲染层一律按 deckId 取标签；deckLabels 的键是 URL 令牌，只在这里做一次转换。
const deckLabelOf = (deckId: string) => deckLabels.get(fnv1a(deckId)) || deckId.slice(0, 12);

export function render() {
  const all = dataset();
  const desc = describeDataset(all, fnv1a);
  refreshDeckLabels(desc);
  const shown = applyFilters(all, filters, fnv1a);
  root.innerHTML = `<header class="ahead"><a href="/">← 返回实验台</a><h1>分析控制台</h1>
    <span class="count">命中 ${shown.length} / ${all.length}</span></header>
    <div id="filter-bar">${renderFilterBar(desc, filters, deckLabelOf)}</div>
    <div id="modules"></div>`;
  bindFilterEvents(desc);
}

function bindFilterEvents(desc: ReturnType<typeof describeDataset>) {
  const toggle = (key: 'users' | 'decks' | 'opponents', all: string[], value: string) => {
    const current = filters[key] ?? all;
    const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value];
    filters = { ...filters, [key]: next.length === all.length ? null : next };
    render();
  };
  root.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach(b => {
    b.onclick = () => {
      const group = b.dataset.chip!, value = b.dataset.value!;
      if (group === 'user') toggle('users', desc.users.map(u => u.name), value);
      if (group === 'deck') toggle('decks', desc.decks.map(d => d.token), value);
      if (group === 'opponent') toggle('opponents', desc.opponents.map(o => o.type), value);
    };
  });
  const sel = (id: string, key: 'turn' | 'split' | 'sort') => {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (el) el.onchange = () => { filters = { ...filters, [key]: el.value || null }; render(); };
  };
  sel('f-turn', 'turn'); sel('f-split', 'split'); sel('f-sort', 'sort');
  const reset = document.getElementById('f-reset');
  if (reset) reset.onclick = () => { filters = emptyFilters(); render(); };
}

async function boot() {
  root.innerHTML = '<p class="muted">正在读取部署数据…</p>';
  try {
    const records = await loadServerRecords();
    sources = [{ name: '当前部署', records, local: false }];
    filters = decodeHash(location.hash, availableOf(describeDataset(records, fnv1a)));
  } catch (e) {
    root.innerHTML = `<div class="error"><p>${(e as Error).message}</p><button id="retry">重试</button></div>`;
    document.getElementById('retry')!.onclick = () => void boot();
    return;
  }
  render();
}

void boot();
```

在 `src/analytics.css` 中追加筛选栏样式：

```css
.ahead { display: flex; align-items: baseline; gap: 1rem; margin-bottom: 1rem; }
.ahead h1 { font-size: 1.1rem; margin: 0; }
.ahead .count { margin-left: auto; font-variant-numeric: tabular-nums; opacity: .7; }
.filters { position: sticky; top: 0; background: #fff; padding: .75rem 0; border-bottom: 1px solid #e5e5e5; z-index: 2; }
.fgroup { display: flex; gap: .5rem; align-items: baseline; margin-bottom: .4rem; flex-wrap: wrap; }
.flabel { font-size: .75rem; opacity: .6; min-width: 4.5rem; }
.chips { display: flex; flex-wrap: wrap; gap: .25rem; }
.chip { font-size: .75rem; padding: .1rem .5rem; border-radius: 999px; border: 1px solid #ddd; background: transparent; cursor: pointer; }
.chip[data-chip-on="1"] { border-color: #333; background: #f0f0f0; font-weight: 600; }
.fcontrols { gap: 1rem; }
.fcontrols label { font-size: .75rem; display: flex; gap: .3rem; align-items: center; }
.error { padding: 1rem; border: 1px solid #c00; border-radius: 8px; }
@media (max-width: 640px) { .flabel { min-width: 100%; } }
```

- [ ] **Step 6: 运行测试确认通过**

```bash
npm test
npx tsc --noEmit
npm run build
```

预期：`pass 52`、`fail 0`；`tsc` 无输出；构建成功。

- [ ] **Step 7: 人工确认页面可用**

```bash
npm start
```

打开 `http://127.0.0.1:3000/analytics.html`。预期：顶部显示「分析控制台」与命中计数；三行 chips 可点击切换选中态，命中数随之变化；「重置筛选」恢复全选。若部署没有数据，先用 `curl -X POST -H 'Content-Type: application/json' -d "{\"text\":\"$(cat tests/fixtures/decisions.jsonl | head -50 | sed 's/"/\\"/g')\"}" http://127.0.0.1:3000/api/import` 之类的方式导入——或直接接受空数据集并在 Task 15 完成后用拖入方式验证。

- [ ] **Step 8: 提交**

```bash
git add src/filters.mjs src/render.mjs src/data.ts src/analytics.ts src/analytics.css tests/filters.test.mjs tests/render.test.mjs
git commit -m "feat(analytics): 数据集描述、页面骨架与筛选栏"
```

---

### Task 10: 模块① 概览

**Files:**
- Modify: `src/render.mjs`
- Modify: `tests/render.test.mjs`
- Modify: `src/analytics.ts`
- Modify: `src/analytics.css`

**Interfaces:**
- Consumes: `statistics`, `wilson` (Tasks 2-3)
- Produces: `renderOverview(records) -> string`、`pct(x) -> string`、`fmtCI(ci) -> string`

- [ ] **Step 1: 写失败的测试**

在 `tests/render.test.mjs` 的 import 中加入 `renderOverview, pct`，末尾追加：

```js
test('pct 与空值', () => {
  assert.equal(pct(0.505), '50.5%');
  assert.equal(pct(1), '100.0%');
  assert.equal(pct(null), '—');
});

test('renderOverview 呈现固定向量', () => {
  const html = renderOverview(FULL);
  assert.match(html, /438/);
  assert.match(html, /50\.5%/);
  assert.match(html, /45\.8/); assert.match(html, /55\.1/);
  assert.match(html, /3\.46/);
  assert.match(html, /221/); assert.match(html, /217/);
  // 星级分母必须是全部 Keep（221），不是总记录数
  assert.match(html, /35\.3%/, '3 星 78/221 = 35.3%');
  assert.match(html, /34\.8%/, '4 星 77/221 = 34.8%');
  assert.match(html, /未评分/);
});

test('renderOverview 处理空集与全 Mulligan', () => {
  const empty = renderOverview([]);
  assert.match(empty, /还没有/);
  assert.doesNotMatch(empty, /NaN/);
  const allM = renderOverview(FULL.filter(r => r.decision === 'M'));
  assert.doesNotMatch(allM, /NaN/);
  assert.match(allM, /—/, '没有已评分 Keep 时均分显示破折号');
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/render.test.mjs
```

预期：FAIL，`renderOverview is not a function`。

- [ ] **Step 3: 实现**

在 `src/render.mjs` 顶部加入 import，并在末尾追加：

```js
import { statistics, wilson } from '../server/stats-core.mjs';

export const pct = x => x === null || x === undefined || Number.isNaN(x) ? '—' : (x * 100).toFixed(1) + '%';
export const fmtCI = ci => ci ? `95% [${(ci.lo * 100).toFixed(1)}, ${(ci.hi * 100).toFixed(1)}]` : '样本不足';
const num = (x, digits = 2) => x === null || x === undefined ? '—' : x.toFixed(digits);

const starRow = (label, count, denominator) =>
  `<div class="srow"><span>${esc(label)}</span><div class="sbar"><i style="width:${denominator ? count / denominator * 100 : 0}%"></i></div>
   <span class="mono">${pct(denominator ? count / denominator : null)} <small>(${count})</small></span></div>`;

export function renderOverview(records) {
  const s = statistics(records);
  if (!s.total) return `<section class="card"><h2>概览</h2><p class="muted">当前筛选下还没有决定。放宽筛选条件试试。</p></section>`;
  const ci = wilson(s.keep, s.total);
  return `<section class="card"><h2>概览</h2>
    <div class="stats">
      <div class="stat"><b>${s.total}</b><small>决定</small></div>
      <div class="stat"><b>${pct(s.keep / s.total)}</b><small>Keep · ${esc(fmtCI(ci))}</small></div>
      <div class="stat"><b>${num(s.average)}</b><small>均分 · 中位 ${num(s.median, 1)}</small></div>
      <div class="stat"><b>${s.rated}</b><small>已评分 Keep</small></div>
    </div>
    <div class="km2"><i class="k" style="width:${s.keep / s.total * 100}%">KEEP ${s.keep}</i><i class="m" style="width:${s.mulligan / s.total * 100}%">MULLIGAN ${s.mulligan}</i></div>
    <p class="flabel">星级分布（分母 = 全部 Keep ${s.keep}）</p>
    ${[5, 4, 3, 2, 1].map(n => starRow(n + ' ★', s.stars[n - 1], s.keep)).join('')}
    ${starRow('未评分', s.unrated, s.keep)}
  </section>`;
}
```

- [ ] **Step 4: 接进页面**

`src/analytics.ts` 中 import `renderOverview`，把 `render()` 里的 `<div id="modules"></div>` 改为：

```ts
    <div id="modules">${renderOverview(shown)}</div>`;
```

`src/analytics.css` 追加：

```css
.card { border: 1px solid #e5e5e5; border-radius: 12px; padding: 1rem; margin: .75rem 0; }
.card h2 { font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; opacity: .6; margin: 0 0 .75rem; }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: .75rem; margin-bottom: .75rem; }
.stat b { display: block; font-size: 1.4rem; font-variant-numeric: tabular-nums; }
.stat small { opacity: .6; font-size: .7rem; }
.km2 { display: flex; height: 22px; border-radius: 4px; overflow: hidden; border: 1px solid #e5e5e5; }
.km2 i { display: flex; align-items: center; justify-content: center; font-style: normal; font-size: .65rem; font-weight: 600; }
.km2 .k { background: #dfe9df; } .km2 .m { background: #f2f2f2; }
.srow { display: grid; grid-template-columns: 3rem 1fr 6rem; gap: .5rem; align-items: center; font-size: .75rem; margin: 2px 0; }
.sbar { height: 8px; background: #f2f2f2; border-radius: 2px; position: relative; }
.sbar i { position: absolute; inset: 0 auto 0 0; background: #999; border-radius: 2px; }
.mono { font-variant-numeric: tabular-nums; text-align: right; }
.muted { opacity: .6; }
```

- [ ] **Step 5: 验证**

```bash
npm test && npx tsc --noEmit && npm run build
```

预期：`pass 55`、`fail 0`，构建成功。

- [ ] **Step 6: 提交**

```bash
git add src/render.mjs src/analytics.ts src/analytics.css tests/render.test.mjs
git commit -m "feat(analytics): 概览模块"
```

---

### Task 11: 模块② 分面对比

**Files:**
- Modify: `src/render.mjs`
- Modify: `tests/render.test.mjs`
- Modify: `src/analytics.ts`
- Modify: `src/analytics.css`

**Interfaces:**
- Consumes: `aggregate`, `groupKeys` (Tasks 4-5)
- Produces: `intervalBar(ci, lowSample) -> string`、`renderFacets(records, split, sort, deckLabelOf) -> string`

- [ ] **Step 1: 写失败的测试**

在 import 中加入 `renderFacets, intervalBar`，末尾追加：

```js
test('intervalBar 的观测点与区间端点落在正确位置', () => {
  const html = intervalBar({ p: 0.5, lo: 0.4, hi: 0.6 }, false);
  assert.match(html, /left:\s*50%/);
  assert.match(html, /left:\s*40%/);
  assert.ok(html.includes('20%'), '区间宽度 hi-lo = 20%');
  assert.doesNotMatch(html, /low-sample/);
  assert.match(intervalBar({ p: 0.5, lo: 0.4, hi: 0.6 }, true), /low-sample/);
});

test('renderFacets 按用户拆分，小样本被标记', () => {
  const html = renderFacets(FULL, 'user', 'rate', DECK_LABEL_OF);
  assert.match(html, /U1/);
  assert.match(html, /368/);
  assert.match(html, /48\.9%/);
  assert.equal((html.match(/low-sample/g) || []).length, 4, 'n 为 8、2、1、1 的四组应被标记');
});

test('renderFacets 的排序模式', () => {
  const order = html => [...html.matchAll(/data-facet="([^"]*)"/g)].map(m => m[1]);
  const byRate = order(renderFacets(FULL, 'user', 'rate', DECK_LABEL_OF));
  const byN = order(renderFacets(FULL, 'user', 'n', DECK_LABEL_OF));
  const byName = order(renderFacets(FULL, 'user', 'name', DECK_LABEL_OF));
  assert.equal(byN[0], 'U1', '按样本量排序时最大组在首位');
  assert.notDeepEqual(byRate, byN);
  assert.deepEqual(byName, [...byName].sort());
});

test('renderFacets 不拆分时退化为单组', () => {
  const html = renderFacets(FULL, 'none', 'rate', DECK_LABEL_OF);
  assert.equal((html.match(/data-facet=/g) || []).length, 1);
  assert.match(html, /全部/);
});

test('renderFacets 按套牌拆分时显示可读标签而非 deckId', () => {
  const html = renderFacets(FULL, 'deck', 'n', DECK_LABEL_OF);
  assert.match(html, /套牌 A/);
  assert.doesNotMatch(html, /km1\.DECK/, 'deckId 不得直接出现在界面上');
});
```

`DECK_LABEL_OF` 在 Task 9 的测试文件顶部已定义，直接复用。

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/render.test.mjs
```

预期：FAIL，`renderFacets is not a function`。

- [ ] **Step 3: 实现**

`src/render.mjs` 顶部 import 补上 `aggregate, groupKeys`，末尾追加：

```js
export const LOW_SAMPLE = 10;

// Wilson 区间条：底色填充到观测比例，上面叠一条区间线与两个端点刻度。
// 纯 CSS，无 SVG——这些图形没有坐标系，SVG 不产生收益（spec §7.1）。
export function intervalBar(ci, lowSample) {
  if (!ci) return `<div class="track empty"></div>`;
  const p = ci.p * 100, lo = ci.lo * 100, hi = ci.hi * 100;
  return `<div class="track${lowSample ? ' low-sample' : ''}">
    <div class="fill" style="width:${p}%"></div>
    <div class="ci" style="left:${lo}%;width:${hi - lo}%"></div>
    <div class="cap" style="left:${lo}%"></div><div class="cap" style="left:${hi}%"></div>
    <div class="dot" style="left:${p}%"></div></div>`;
}

const facetLabel = (split, key, deckLabelOf) => {
  if (split === 'none') return '全部';
  if (split === 'deck') return deckLabelOf(key);
  if (split === 'turn') return TURN_LABEL[key] || key;
  if (split === 'opponent') return opponentLabel(key);
  return userLabel(key);
};

export function renderFacets(records, split, sort, deckLabelOf) {
  const keyFn = split === 'none' ? () => 'all' : groupKeys[split];
  const rows = aggregate(records, keyFn);
  if (!rows.length) return `<section class="card"><h2>分面对比</h2><p class="muted">当前筛选下没有可对比的数据。</p></section>`;
  const labelled = rows.map(r => ({ ...r, label: facetLabel(split, r.key, deckLabelOf) }));
  const sorters = {
    rate: (a, b) => (b.total ? b.keep / b.total : 0) - (a.total ? a.keep / a.total : 0),
    n: (a, b) => b.total - a.total,
    name: (a, b) => a.label < b.label ? -1 : a.label > b.label ? 1 : 0,
  };
  labelled.sort(sorters[sort] || sorters.rate);
  const title = { none: '整体', user: '按用户', deck: '按套牌', turn: '按先后手', opponent: '按对手类型' }[split] || '';
  return `<section class="card"><h2>分面对比 · ${esc(title)}</h2>
    <div class="frow fhead"><span>分组</span><span>Keep 率与 95% 置信区间</span><span>K 率</span><span>n</span><span>均分</span></div>
    ${labelled.map(r => `<div class="frow" data-facet="${esc(r.label)}">
      <span class="nm">${esc(r.label)}${r.total < LOW_SAMPLE ? ' <em class="warn">n&lt;10</em>' : ''}</span>
      ${intervalBar(r.ci, r.total < LOW_SAMPLE)}
      <span class="mono">${pct(r.total ? r.keep / r.total : null)}</span>
      <span class="mono">${r.total}</span>
      <span class="mono">${num(r.average)}</span></div>`).join('')}
    <p class="note">粗点是观测比例，横线是 95% Wilson 区间。区间重叠即表示两组在统计上分不开。n &lt; ${LOW_SAMPLE} 的分组已灰显。</p>
  </section>`;
}
```

注意：`num` 在 Task 10 中是模块内私有常量，此处直接复用；若 Task 10 把它写成了非导出的 `const`，保持原样即可，同文件内可见。

- [ ] **Step 4: 接进页面**

`src/analytics.ts` 的 `modules` 内容改为：

```ts
    <div id="modules">${renderOverview(shown)}${renderFacets(shown, filters.split, filters.sort, deckLabelOf)}</div>`;
```

`src/analytics.css` 追加：

```css
.frow { display: grid; grid-template-columns: 9rem 1fr 4rem 3rem 3rem; gap: .5rem; align-items: center; padding: .2rem 0; font-size: .8rem; }
.fhead { font-size: .65rem; text-transform: uppercase; opacity: .5; border-bottom: 1px solid #eee; padding-bottom: .3rem; }
.track { position: relative; height: 16px; background: #f7f7f7; border: 1px solid #eee; border-radius: 3px; }
.track.empty { background: repeating-linear-gradient(45deg, #fafafa, #fafafa 4px, #f0f0f0 4px, #f0f0f0 8px); }
.track.low-sample { opacity: .42; }
.fill { position: absolute; inset: 0 auto 0 0; background: #dfe9df; border-radius: 3px 0 0 3px; }
.ci { position: absolute; top: 7px; height: 2px; background: #555; }
.cap { position: absolute; top: 3px; width: 2px; height: 10px; background: #555; }
.dot { position: absolute; top: 4px; width: 8px; height: 8px; margin-left: -4px; border-radius: 50%; background: #222; border: 1.5px solid #fff; }
.warn { font-style: normal; font-size: .6rem; border: 1px solid #d90; color: #a70; border-radius: 3px; padding: 0 3px; }
.note { font-size: .7rem; opacity: .6; border-top: 1px solid #eee; padding-top: .5rem; margin-top: .5rem; line-height: 1.5; }
@media (max-width: 640px) { .frow { grid-template-columns: 6rem 1fr 3rem; } .frow > :nth-child(n+4) { display: none; } }
```

- [ ] **Step 5: 验证**

```bash
npm test && npx tsc --noEmit && npm run build
```

预期：`pass 60`、`fail 0`。（参考：fixture 里 n<10 的用户组是 8、2、1、1 共四组，套牌组是 2、1 共两组。）

- [ ] **Step 6: 提交**

```bash
git add src/render.mjs src/analytics.ts src/analytics.css tests/render.test.mjs
git commit -m "feat(analytics): 分面对比模块与 Wilson 区间条"
```

---

### Task 12: 模块③ 维度影响与交叉表

**Files:**
- Modify: `src/render.mjs`
- Modify: `tests/render.test.mjs`
- Modify: `src/analytics.ts`
- Modify: `src/analytics.css`

**Interfaces:**
- Consumes: `aggregate`, `crosstab`, `diffCI`, `bonferroniZ`, `groupKeys` (Tasks 3-5)
- Produces: `renderTurnOrder(records) -> string`、`renderCross(records, cross, deckLabelOf) -> string`

模块 ③ 是**固定视角**：不随「拆分依据」变化，始终显示先后手总体效应与交叉表。交叉维度由独立的 `cross` 下拉控制（`none` / `opponent` / `user` / `deck`，默认 `opponent`）。

- [ ] **Step 1: 写失败的测试**

在 import 中加入 `renderTurnOrder, renderCross`，末尾追加：

```js
test('renderTurnOrder 复现全量向量并给出可判定的结论', () => {
  const html = renderTurnOrder(FULL);
  assert.match(html, /先手/); assert.match(html, /后手/);
  assert.match(html, /233/); assert.match(html, /205/);
  assert.match(html, /56\.7%/); assert.match(html, /43\.4%/);
  assert.match(html, /\+13\.2/);
  assert.match(html, /\+3\.9/); assert.match(html, /\+22\.5/);
  assert.match(html, /站得住|不含 0/, '区间不含 0 时必须给出肯定结论');
});

test('renderTurnOrder 在数据不足时不下结论', () => {
  const few = FULL.slice(0, 6);
  const html = renderTurnOrder(few);
  assert.doesNotMatch(html, /NaN/);
  assert.doesNotMatch(html, /站得住/);
  assert.doesNotMatch(renderTurnOrder([]), /NaN/);
  assert.match(renderTurnOrder(FULL.filter(r => r.scenario.onPlay)), /只有一种先后手|无法比较/);
});

test('renderCross 输出交叉表并内置 Bonferroni 校正说明', () => {
  const html = renderCross(FULL, 'opponent', DECK_LABEL_OF);
  assert.match(html, /Devoted Druid Combo/);
  assert.match(html, /\+33\.3/);
  assert.match(html, /2\.94|2\.93/, '15 组比较的校正阈值应出现在横幅里');
  assert.match(html, /未发现|证据不足/, '无一行通过校正时必须明说');
  assert.equal((html.match(/data-cross-row=/g) || []).length, 16);
  const total = [...html.matchAll(/data-cell-n="(\d+)"/g)].reduce((n, m) => n + Number(m[1]), 0);
  assert.equal(total, 438, '交叉表不得丢记录');
});

test('renderCross 的其他交叉维度与关闭态', () => {
  assert.match(renderCross(FULL, 'none', DECK_LABEL_OF), /未启用交叉/);
  const byUser = renderCross(FULL, 'user', DECK_LABEL_OF);
  assert.equal((byUser.match(/data-cross-row=/g) || []).length, 7);
  const byDeck = renderCross(FULL, 'deck', DECK_LABEL_OF);
  assert.match(byDeck, /套牌 A/);
  assert.doesNotMatch(byDeck, /km1\.DECK/);
});

test('renderCross 对 se=0 的退化行不判定显著', () => {
  const base = FULL.find(r => r.opponent && r.scenario.onPlay === true);
  const rows = [
    { ...base, id: 'a', decision: 'K', userId: 'u1' },
    { ...base, id: 'b', decision: 'M', rating: null, userId: 'u2', scenario: { ...base.scenario, onPlay: false } },
  ];
  const html = renderCross(rows, 'opponent', DECK_LABEL_OF);
  assert.doesNotMatch(html, /Infinity/);
  assert.doesNotMatch(html, /NaN/);
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/render.test.mjs
```

预期：FAIL，`renderTurnOrder is not a function`。

- [ ] **Step 3: 实现**

`src/render.mjs` 的 import 补上 `crosstab, diffCI, bonferroniZ`，末尾追加：

```js
const signed = x => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1);

export function renderTurnOrder(records) {
  const rows = aggregate(records, groupKeys.turn);
  const play = rows.find(r => r.key === 'play'), draw = rows.find(r => r.key === 'draw');
  const body = [play, draw].filter(Boolean).map(r => `<div class="frow">
    <span class="nm">${esc(TURN_LABEL[r.key])}</span>${intervalBar(r.ci, r.total < LOW_SAMPLE)}
    <span class="mono">${pct(r.keep / r.total)}</span><span class="mono">${r.total}</span><span class="mono">${num(r.average)}</span></div>`).join('');
  if (!play || !draw) {
    return `<section class="card"><h2>维度影响 · 先后手</h2>${body}
      <p class="note">当前筛选下只有一种先后手，无法比较。</p></section>`;
  }
  const d = diffCI(play.keep, play.total, draw.keep, draw.total);
  const solid = d.z !== null && d.lo * d.hi > 0;
  return `<section class="card"><h2>维度影响 · 先后手</h2>${body}
    <p class="note${solid ? ' good' : ''}">先手比后手${d.diff >= 0 ? '高' : '低'} ${Math.abs(d.diff * 100).toFixed(1)} 个百分点，95% 区间 [${signed(d.lo)}, ${signed(d.hi)}]${
      solid ? '，不含 0 —— 这个差异站得住。' : '，跨过 0 —— 当前样本还分不出差别。'}
    先后手由独立哈希域随机分配（sha256-play-draw-v1），与手牌质量独立，因此这是随机化对照而非相关性巧合。</p></section>`;
}

export function renderCross(records, cross, deckLabelOf) {
  if (cross === 'none') return `<section class="card"><h2>维度影响 · 交叉</h2><p class="muted">未启用交叉维度。</p></section>`;
  const rows = crosstab(records, groupKeys[cross], groupKeys.turn, ['play', 'draw'])
    .sort((a, b) => (b.diff?.diff ?? -Infinity) - (a.diff?.diff ?? -Infinity));
  if (!rows.length) return `<section class="card"><h2>维度影响 · 交叉</h2><p class="muted">当前筛选下没有可交叉的数据。</p></section>`;
  const comparisons = rows.filter(r => r.diff && r.diff.z !== null).length;
  const threshold = comparisons ? bonferroniZ(Math.max(comparisons, 1)) : null;
  const survivors = rows.filter(r => r.diff && r.diff.z !== null && Math.abs(r.diff.z) >= threshold);
  const label = key => cross === 'deck' ? deckLabelOf(key) : cross === 'opponent' ? opponentLabel(key) : userLabel(key);
  const cell = c => `<span class="cellv${c.total < LOW_SAMPLE ? ' low-sample' : ''}" data-cell-n="${c.total}"
    style="background:rgba(90,140,90,${c.total ? (c.keep / c.total * 0.35).toFixed(3) : 0})">${
    c.total ? pct(c.keep / c.total) : '—'}<small>${c.keep}/${c.total}</small></span>`;
  return `<section class="card"><h2>维度影响 · 先后手 × ${esc({ opponent: '对手类型', user: '用户', deck: '套牌' }[cross])}</h2>
    <p class="banner${survivors.length ? '' : ' warn-banner'}">${
      comparisons
        ? `同时比较 ${comparisons} 组，Bonferroni 校正后需 z ≥ ${threshold.toFixed(2)}。` +
          (survivors.length ? `其中 ${survivors.length} 组通过：${survivors.map(r => esc(label(r.key))).join('、')}。`
                            : '未发现任一组通过校正 —— 证据不足以说明该维度会调节先后手效应。')
        : '当前筛选下没有可比较的成对格子。'}</p>
    <div class="crow chead"><span>分组</span><span>先手</span><span>后手</span><span>先手优势与 95% 区间</span><span>差值</span></div>
    ${rows.map(r => {
      const low = r.cells.some(c => c.total < LOW_SAMPLE);
      const d = r.diff;
      const clamp = v => Math.max(0, Math.min(100, 50 + v * 100 * 0.5 / 0.7));
      return `<div class="crow${low ? ' low-sample' : ''}" data-cross-row="${esc(label(r.key))}">
        <span class="nm">${esc(label(r.key))}${low ? ' <em class="warn">n&lt;10</em>' : ''}</span>
        ${cell(r.cells[0])}${cell(r.cells[1])}
        <div class="track diff">${d ? `<div class="zero"></div>
          <div class="ci" style="left:${clamp(d.lo)}%;width:${clamp(d.hi) - clamp(d.lo)}%"></div>
          <div class="cap" style="left:${clamp(d.lo)}%"></div><div class="cap" style="left:${clamp(d.hi)}%"></div>
          <div class="dot" style="left:${clamp(d.diff)}%"></div>` : '<div class="zero"></div>'}</div>
        <span class="mono">${d ? signed(d.diff) : '—'}</span></div>`;
    }).join('')}
    <p class="note">色块深浅随 Keep 率；右侧圆点是差值，横线是 95% 区间，竖线是零点 —— 区间压住竖线即分不出差别。刻度范围 ±70 个百分点。<br>
    想真正测量对手影响：换一个对手集合标识重放同一段起手编号。手牌与先后手由 (deckId, seed, index) 锁死不变，只有对手会变，那才是配对实验。</p>
  </section>`;
}
```

- [ ] **Step 4: 接进页面**

`src/analytics.ts`：import 两个新函数；在筛选栏的 `fcontrols` 里加交叉维度下拉（`src/render.mjs` 的 `renderFilterBar` 中，在「排序」之前插入）：

```js
      <label>交叉维度<select id="f-cross">${[['none', '不交叉'], ['opponent', '按对手类型'], ['user', '按用户'], ['deck', '按套牌']].map(([v, t]) => option(v, t, filters.cross)).join('')}</select></label>
```

`bindFilterEvents` 中补 `sel('f-cross', 'cross');`（并把 `sel` 的 key 类型扩为 `'turn' | 'split' | 'sort' | 'cross'`）。`modules` 内容追加：

```ts
${renderTurnOrder(shown)}${renderCross(shown, filters.cross, deckLabelOf)}
```

`src/analytics.css` 追加：

```css
.crow { display: grid; grid-template-columns: 9rem 4.5rem 4.5rem 1fr 3.5rem; gap: .5rem; align-items: center; padding: .2rem 0; font-size: .8rem; }
.chead { font-size: .65rem; text-transform: uppercase; opacity: .5; border-bottom: 1px solid #eee; padding-bottom: .3rem; }
.cellv { text-align: center; border-radius: 4px; padding: 2px 0; font-size: .72rem; line-height: 1.25; font-variant-numeric: tabular-nums; }
.cellv small { display: block; font-size: .58rem; opacity: .6; }
.cellv.low-sample { opacity: .45; }
.crow.low-sample { opacity: .5; }
.track.diff .zero { position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: #bbb; }
.banner { font-size: .72rem; line-height: 1.55; border: 1px solid #e5e5e5; border-radius: 8px; padding: .5rem .65rem; margin-bottom: .6rem; }
.banner.warn-banner { border-color: #d90; background: #fffaf0; }
.note.good { border-top-color: #6a6; }
@media (max-width: 640px) { .crow { grid-template-columns: 6rem 3.5rem 3.5rem 1fr; } .crow > :nth-child(5) { display: none; } }
```

- [ ] **Step 5: 验证**

```bash
npm test && npx tsc --noEmit && npm run build
```

预期：`pass 65`、`fail 0`。

- [ ] **Step 6: 提交**

```bash
git add src/render.mjs src/analytics.ts src/analytics.css tests/render.test.mjs
git commit -m "feat(analytics): 先后手效应与交叉表，内置 Bonferroni 校正"
```

---

### Task 13: 模块④ 同手分歧榜

**Files:**
- Modify: `src/render.mjs`
- Modify: `tests/render.test.mjs`
- Modify: `src/analytics.ts`
- Modify: `src/analytics.css`

**Interfaces:**
- Consumes: `disagreements` (Task 6)、`deckSummary` 不需要
- Produces: `renderDisagreements(records, ignoreOpponent, deckLabelOf) -> string`，其中 `deckLabelOf: (deckId: string) => string`

- [ ] **Step 1: 写失败的测试**

```js
test('renderDisagreements 列出重叠手牌并按分歧度排序', () => {
  const html = renderDisagreements(FULL, false, DECK_LABEL_OF);
  assert.equal((html.match(/data-scene=/g) || []).length, 36);
  assert.match(html, /36 手有重叠/);
  const dissents = [...html.matchAll(/data-dissent="([\d.]+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(dissents, [...dissents].sort((a, b) => b - a));
  assert.ok(dissents[0] > 0);
  assert.match(html, /忽略对手集合差异/);
});

test('renderDisagreements 展开矩阵含每人决定与星级', () => {
  const html = renderDisagreements(FULL, false, DECK_LABEL_OF);
  assert.match(html, /Keep/); assert.match(html, /Mulligan/);
  assert.match(html, /U1/);
  assert.doesNotMatch(html, /km1\.DECK/, 'deckId 不得直接出现');
});

test('renderDisagreements 的空状态与 ignoreOpponent', () => {
  const empty = renderDisagreements([], false, DECK_LABEL_OF);
  assert.match(empty, /还没有/);
  assert.doesNotMatch(empty, /NaN/);
  const loose = renderDisagreements(FULL, true, DECK_LABEL_OF);
  assert.equal((loose.match(/data-scene=/g) || []).length, 35);
});

test('renderDisagreements 转义手牌里的危险字符', () => {
  const base = FULL.find(r => r.opponent);
  const nasty = JSON.stringify(['<img src=x>', 'B', 'C', 'D', 'E', 'F', 'G']);
  const a = { ...base, id: 'x1', handKey: nasty, userId: 'u1', userName: 'U1', decision: 'K' };
  const b = { ...base, id: 'x2', handKey: nasty, userId: 'u2', userName: 'U2', decision: 'M', rating: null };
  const html = renderDisagreements([a, b], false, DECK_LABEL_OF);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/render.test.mjs
```

预期：FAIL，`renderDisagreements is not a function`。

- [ ] **Step 3: 实现**

import 补上 `disagreements`，末尾追加：

```js
// handKey 是排序后七张牌的 JSON 数组字符串。解析失败时退回原文（已转义）。
const handNames = handKey => { try { const a = JSON.parse(handKey); return Array.isArray(a) ? a : [handKey]; } catch { return [handKey]; } };

// deckLabelOf 是 (deckId) => 可读标签 的闭包，由页面注入；
// 这里不直接接受标签 Map，因为 Map 的键是 FNV 令牌而非 deckId。
export function renderDisagreements(records, ignoreOpponent, deckLabelOf) {
  const rows = disagreements(records, { ignoreOpponent });
  const head = `<section class="card"><h2>同手分歧榜</h2>
    <label class="toggle"><input type="checkbox" id="d-ignore-opponent"${ignoreOpponent ? ' checked' : ''}> 忽略对手集合差异</label>`;
  if (!rows.length) {
    return `${head}<p class="muted">当前筛选下还没有被两人以上评价过的同一手牌。需要至少两位用户对相同套牌、相同起手编号做出决定。</p></section>`;
  }
  const split = rows.filter(r => r.dissent > 0).length;
  return `${head}
    <p class="note">${rows.length} 手有重叠 · ${split} 手有分歧。按分歧度降序，完全一致的沉底。</p>
    ${rows.map(r => {
      const names = handNames(r.sample.handKey);
      const scene = [TURN_LABEL[r.sample.scenario ? (r.sample.scenario.onPlay ? 'play' : 'draw') : 'unknown'],
                     opponentLabel(r.sample.opponent ? r.sample.opponent.type : 'none')].join(' · ');
      return `<details class="scene" data-scene="${esc(r.sample.handKey)}" data-dissent="${r.dissent.toFixed(4)}">
        <summary><span class="hand">${names.slice(0, 3).map(esc).join(' / ')}${names.length > 3 ? ` …${names.length} 张` : ''}</span>
          <span class="mono">${esc(scene)}</span><span class="mono">${r.users} 人</span>
          <span class="split"><i class="k" style="width:${r.keep / r.total * 100}%"></i><i class="m" style="width:${r.mulligan / r.total * 100}%"></i></span></summary>
        <p class="handfull">${names.map(esc).join(' / ')}</p>
        <p class="muted small">${esc(deckLabelOf(r.sample.deckId))}</p>
        <div class="matrix">${r.records.map(x => `<div class="cell">
          <div class="mono small">${esc(userLabel(x.userName ?? ('anon:' + x.userId)))}</div>
          <b class="${x.decision === 'K' ? 'k' : 'm'}">${x.decision === 'K' ? 'Keep' : 'Mulligan'}${x.rating ? ' · ' + x.rating + ' ★' : ''}</b></div>`).join('')}</div>
      </details>`;
    }).join('')}
  </section>`;
}
```

- [ ] **Step 4: 接进页面**

`src/analytics.ts` 增加状态 `let ignoreOpponent = false;`，`modules` 追加 `${renderDisagreements(shown, ignoreOpponent, deckLabelOf)}`，并在 `bindFilterEvents` 末尾绑定：

```ts
  const ig = document.getElementById('d-ignore-opponent') as HTMLInputElement | null;
  if (ig) ig.onchange = () => { ignoreOpponent = ig.checked; render(); };
```

`src/analytics.css` 追加：

```css
.scene summary { display: grid; grid-template-columns: 1fr 10rem 3.5rem 4rem; gap: .5rem; align-items: center; font-size: .75rem; padding: .35rem 0; border-top: 1px solid #eee; cursor: pointer; }
.scene .hand { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.split { display: flex; height: 10px; border-radius: 2px; overflow: hidden; border: 1px solid #eee; }
.split .k { background: #dfe9df; } .split .m { background: #f0dede; }
.matrix { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .4rem; margin: .4rem 0 .6rem; }
.matrix .cell { border: 1px solid #eee; border-radius: 6px; padding: .35rem .5rem; }
.matrix .k { color: #276; } .matrix .m { color: #a44; }
.handfull { font-size: .72rem; margin: .3rem 0; }
.small { font-size: .65rem; }
.toggle { font-size: .72rem; display: flex; gap: .3rem; align-items: center; margin-bottom: .5rem; }
@media (max-width: 640px) { .scene summary { grid-template-columns: 1fr 3.5rem; } .scene summary > :nth-child(2), .scene summary > :nth-child(4) { display: none; } }
```

- [ ] **Step 5: 验证**

```bash
npm test && npx tsc --noEmit && npm run build
```

预期：`pass 69`、`fail 0`。

- [ ] **Step 6: 提交**

```bash
git add src/render.mjs src/analytics.ts src/analytics.css tests/render.test.mjs
git commit -m "feat(analytics): 同手分歧榜"
```

---

### Task 14: URL hash 接线

`src/filters.mjs` 的编解码在 Task 8 已经完成并测试。本 Task 只做 DOM 侧接线。

**Files:**
- Modify: `src/analytics.ts`

**Interfaces:**
- Consumes: `encodeHash`, `decodeHash`, `availableOf` (Task 8)
- Produces: 无新导出

- [ ] **Step 1: 在 render 末尾同步 hash**

`src/analytics.ts` import 补上 `encodeHash`，在 `render()` 的 `bindFilterEvents(desc)` 之后追加：

```ts
  const hash = encodeHash(filters, sources.some(s => s.local));
  if (hash !== location.hash) history.replaceState(null, '', hash || location.pathname);
```

用 `replaceState` 而非 `pushState`：每改一次筛选就压一条历史会让浏览器后退键变得无法使用。

- [ ] **Step 2: 支持前进后退与手工改地址栏**

在 `boot()` 之前加入：

```ts
window.addEventListener('hashchange', () => {
  const all = dataset();
  const next = decodeHash(location.hash, availableOf(describeDataset(all, fnv1a)));
  if (JSON.stringify(next) === JSON.stringify(filters)) return;
  filters = next;
  render();
});
```

守卫这一层比较是必要的：`replaceState` 不触发 `hashchange`，但用户手工编辑地址栏会触发，若不比较就会造成一次多余的全量重绘。

- [ ] **Step 3: 本地数据提示**

在 `render()` 的 `header` 中，当 `sources.some(s => s.local)` 为真时追加一行提示：

```ts
    ${sources.some(s => s.local) ? '<p class="note warn-banner">当前结果含本地文件数据，分享此链接时对方看到的结果可能不同。</p>' : ''}
```

- [ ] **Step 4: 验证**

```bash
npm test && npx tsc --noEmit && npm run build
npm start
```

在浏览器中：勾掉一个用户 → 地址栏出现 `#u=...`；刷新页面 → 筛选保持；手工把 hash 改成 `#u=幽灵用户&split=deck` 回车 → 用户筛选被忽略（全选）但拆分依据变为按套牌；点「重置筛选」→ hash 清空。

- [ ] **Step 5: 提交**

```bash
git add src/analytics.ts
git commit -m "feat(analytics): 筛选状态与 URL hash 双向同步"
```

---

### Task 15: 拖入本地 JSONL

**Files:**
- Modify: `src/data.ts`
- Modify: `src/analytics.ts`
- Modify: `src/render.mjs`
- Modify: `tests/render.test.mjs`
- Modify: `src/analytics.css`

**Interfaces:**
- Consumes: `parseJsonl` (Task 9)
- Produces: `renderSources(sources) -> string`

- [ ] **Step 1: 写失败的测试**

```js
test('renderSources 列出数据源与移除按钮', () => {
  const html = renderSources([
    { name: '当前部署', records: new Array(438), local: false },
    { name: 'k-or-m.jsonl', records: new Array(12), local: true },
  ]);
  assert.match(html, /当前部署/); assert.match(html, /438/);
  assert.match(html, /k-or-m\.jsonl/); assert.match(html, /12/);
  assert.equal((html.match(/data-remove-source=/g) || []).length, 1, '只有本地源可移除');
  assert.match(renderSources([{ name: '当前部署', records: [], local: false }]), /拖入/);
});

test('renderSources 转义文件名', () => {
  const html = renderSources([{ name: '<img src=x>.jsonl', records: [], local: true }]);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});
```

在 `tests/render.test.mjs` 的 import 中加入 `renderSources`。

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test tests/render.test.mjs
```

预期：FAIL，`renderSources is not a function`。

- [ ] **Step 3: 实现渲染**

`src/render.mjs` 末尾追加：

```js
export function renderSources(sources) {
  return `<div class="sources">
    ${sources.map((s, i) => `<span class="chip source">${esc(s.name)} · ${s.records.length} 条${
      s.local ? `<button data-remove-source="${i}" title="移除">×</button>` : ''}</span>`).join('')}
    <button id="add-source" class="chip">＋ 拖入或选择 JSONL</button>
    <input type="file" id="source-file" accept=".jsonl,.ndjson,.json" hidden multiple>
  </div>`;
}
```

- [ ] **Step 4: 实现文件读取与拖放**

`src/data.ts` 追加：

```ts
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export async function readSourceFile(file: File): Promise<Source & { skipped: number[] }> {
  if (file.size > MAX_FILE_BYTES) throw Error(`${file.name} 超过 20 MB，无法读取`);
  const { records, skipped } = parseJsonl(await file.text());
  if (!records.length) throw Error(`${file.name} 里没有可用的决定记录`);
  return { name: file.name, records, local: true, skipped };
}
```

`src/analytics.ts`：import `readSourceFile` 与 `renderSources`；`header` 下方插入 `${renderSources(sources)}`；`bindFilterEvents` 末尾追加：

```ts
  const fileInput = document.getElementById('source-file') as HTMLInputElement | null;
  const addBtn = document.getElementById('add-source');
  if (addBtn && fileInput) {
    addBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => { void ingest([...(fileInput.files || [])]); fileInput.value = ''; };
  }
  root.querySelectorAll<HTMLButtonElement>('[data-remove-source]').forEach(b => {
    b.onclick = () => { sources.splice(Number(b.dataset.removeSource), 1); render(); };
  });
```

在模块作用域加入摄取函数与整页拖放：

```ts
let notice = '';

async function ingest(files: File[]) {
  const messages: string[] = [];
  for (const file of files) {
    try {
      const source = await readSourceFile(file);
      sources.push(source);
      messages.push(`${file.name}：读入 ${source.records.length} 条${source.skipped.length ? `，跳过 ${source.skipped.length} 行（第 ${source.skipped.slice(0, 5).join('、')} 行等）` : ''}`);
    } catch (e) {
      messages.push((e as Error).message);
    }
  }
  notice = messages.join('；');
  render();
}

for (const type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, e => {
    e.preventDefault();
    if (type === 'drop') void ingest([...((e as DragEvent).dataTransfer?.files || [])]);
  });
}
```

在 `render()` 的 header 之后输出 `notice`：

```ts
    ${notice ? `<p class="note">${esc(notice)}</p>` : ''}
```

（`esc` 需从 `./render.mjs` 一并 import。）

坏行**逐行跳过并报行号**，不整批拒绝——这与 `server/store.mjs` 的 import 语义有意不同：那里是写库路径必须严格，这里是只读探索视图。

- [ ] **Step 5: 样式**

```css
.sources { display: flex; gap: .3rem; flex-wrap: wrap; margin-bottom: .6rem; }
.chip.source { display: inline-flex; gap: .3rem; align-items: center; }
.chip.source button { border: 0; background: transparent; cursor: pointer; font-size: .8rem; line-height: 1; padding: 0 2px; }
```

- [ ] **Step 6: 验证**

```bash
npm test && npx tsc --noEmit && npm run build
npm start
```

浏览器中把 `tests/fixtures/decisions.jsonl` 拖到页面上：数据源出现第二个 chip，命中数增加，各模块数字随之变化；再次拖入同一文件 → 合并去重后总数不变（`mergeRecords` 生效）；点 `×` 移除 → 恢复。另造一个含坏行的文件验证「跳过 N 行」提示。

- [ ] **Step 7: 提交**

```bash
git add src/data.ts src/analytics.ts src/render.mjs src/analytics.css tests/render.test.mjs
git commit -m "feat(analytics): 拖入本地 JSONL 并与部署数据合并"
```

---

### Task 16: 主页入口、端到端烟测与响应式

**Files:**
- Modify: `src/app.ts`
- Modify: `tests/browser-check.mjs`
- Modify: `README.md`

**Interfaces:**
- Consumes: 全部前序 Task
- Produces: 无新导出

- [ ] **Step 1: 主页加入口链接**

`src/app.ts` 中，`app.innerHTML` 的 `<header>` 里，在 `<span class="local">` 之前插入：

```html
<a class="button" href="/analytics.html">分析控制台 ↗</a>
```

- [ ] **Step 2: 追加端到端烟测**

在 `tests/browser-check.mjs` 的 `if(process.env.SCREENSHOT_PATH)` 之前插入：

```js
 // 分析控制台烟测
 const analytics = await browser.newPage({viewport:{width:1440,height:1050}});
 const analyticsErrors=[];analytics.on('pageerror',e=>analyticsErrors.push(e.message));
 await analytics.goto('http://127.0.0.1:3001/analytics.html');
 await analytics.locator('#filter-bar').waitFor();
 assert.match(await analytics.locator('.ahead .count').innerText(),/命中 \d+ \/ \d+/);
 assert.ok(await analytics.locator('[data-chip="user"]').count()>=1,'应至少有一个用户 chip');
 const before=await analytics.locator('.ahead .count').innerText();
 await analytics.locator('[data-chip="user"]').first().click();
 await analytics.waitForFunction(t=>!document.querySelector('.ahead .count').textContent.includes(t),before.split(' ')[1]);
 assert.match(page.url()===''?'':await analytics.evaluate(()=>location.hash),/u=/,'取消勾选后 hash 应记录用户筛选');
 await analytics.reload();
 await analytics.locator('#filter-bar').waitFor();
 assert.notEqual(await analytics.locator('.ahead .count').innerText(),before,'刷新后筛选应从 hash 恢复');
 await analytics.locator('#f-reset').click();
 assert.equal(await analytics.locator('.ahead .count').innerText(),before);
 await analytics.locator('#f-split').selectOption('user');
 assert.ok(await analytics.locator('[data-facet]').count()>=1);
 await analytics.locator('#f-cross').selectOption('opponent');
 assert.ok(await analytics.locator('.card').count()>=4,'四个模块都应渲染');
 await analytics.setViewportSize({width:390,height:844});
 assert.equal(await analytics.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'390px 下不得横向溢出');
 assert.deepEqual(analyticsErrors,[]);
 await analytics.close();
 console.log('ANALYTICS PASS: 加载、筛选、hash 往返、拆分、交叉、移动端无溢出');
```

- [ ] **Step 3: 运行烟测**

```bash
npm run build
PLAYWRIGHT_MODULE=playwright node tests/browser-check.mjs
```

预期：末尾打印 `UI PASS:` 与 `ANALYTICS PASS:`。若本机没有 Playwright，跳过本步并在提交信息中注明未执行；**不得**据此声称烟测通过。

- [ ] **Step 4: 更新 README**

在 `README.md` 的「验证与结构」小节文件清单中追加：

```markdown
- `analytics.html` / `src/analytics.ts`：分析控制台页面。
- `server/stats-core.mjs`：零依赖统计原语，前后端共用。
```

并在「用户记录」小节之后新增一节：

```markdown
## 分析控制台

页面顶部「分析控制台 ↗」进入 `/analytics.html`。启动时读取当前部署的全部决定，在浏览器内做聚合，不新增服务端接口。

- 筛选：多选用户、多选套牌、先后手、对手类型；「拆分依据」把当前结果拆成并排的分组做对比。
- 每个比例都带 Wilson 95% 置信区间与样本量；n 小于 10 的分组会灰显。
- 「先后手 × 对手类型」交叉表在同时比较多组时自动做 Bonferroni 校正，不会把随机波动标成显著。
- 「同手分歧榜」列出被两人以上评价过的同一手牌，按分歧程度排序。
- 筛选状态写进地址栏，可分享、刷新保持。
- 可直接拖入导出的 JSONL 文件，与部署数据合并分析；重复记录按同一手牌场景去重、取较新者。

样本量小的时候，分组之间的差异大多分不开——这是数据的真实状态。想测量对手类型的影响，用不同的对手集合标识重放同一段起手编号：手牌与先后手由套牌、种子、编号锁死不变，只有对手会变。
```

- [ ] **Step 5: 全量验证**

```bash
npm test
npx tsc --noEmit
npm run build
```

预期：`pass 71`、`fail 0`；`tsc` 无输出；`dist/index.html` 与 `dist/analytics.html` 均存在。

- [ ] **Step 6: 提交**

```bash
git add src/app.ts tests/browser-check.mjs README.md
git commit -m "feat(analytics): 主页入口、端到端烟测与文档"
```

---

## 完成标准

- `npm test` 全绿，其中新增测试覆盖 `server/stats-core.mjs`、`src/deck.mjs`、`src/filters.mjs`、`src/render.mjs`
- `npx tsc --noEmit` 无错
- `npm run build` 产出 `dist/index.html` 与 `dist/analytics.html`
- 分析页在 1440px 与 390px 下均可用，390px 无横向溢出
- 服务端 `.mjs` 运行时逻辑除 `statistics()` 的搬迁外零改动
- `package.json` 的 `dependencies` 仍不存在，`devDependencies` 仍只有 `typescript` 与 `vite`
