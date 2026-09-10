# K/M 用户记录可视化 · 设计文档

日期：2026-09-08
状态：待实现

## 1. 目标

为 K/M 起手决策实验室增加一个**分析控制台**，把已收集的决定数据变成可探索的视图：Keep/Mulligan 比例、先后手与对手类型的影响，支持单/多用户、单/多套牌的整合视图与对比视图。

主要使用者是实验组织者（跨用户、跨套牌找规律）；个人视角作为次要场景由同一套计算逻辑支撑。

## 2. 范围

### 2.1 做

- 独立分析页 `/analytics.html`
- 前端全量聚合（不新增服务端接口）
- 四个模块：概览、分面对比、维度影响（含先后手 × 对手类型交叉）、同手分歧榜
- 每个比例带 Wilson 95% 置信区间与样本量；多重比较自动做 Bonferroni 校正
- 筛选状态编码进 URL hash
- 支持拖入本地 JSONL 与服务器数据合并分析

### 2.2 不做（YAGNI）

- 时间趋势分析（`createdAt` / `updatedAt` 维度）
- 卡牌层面分析（哪张牌最常导致 Keep）
- 图表导出为图片
- 服务端聚合接口
- 任何鉴权或权限控制（沿用现有「可信测试者、无鉴权」前提）

## 3. 数据性质（设计约束的来源）

基于两份真实导出（438 条 / 368 条，后者是前者的严格子集）实测：

| 观察 | 数值 | 对设计的影响 |
| --- | --- | --- |
| 规模 | 438 条 / 834 KB / 单条约 1.9 KB | 前端全量聚合完全可行；体积主要来自每条重复的 `deckId`(~700 字符) 与 `setId`(~450 字符) base64 |
| 用户倾斜 | 368 / 36 / 22 / 8 / 2 / 1 / 1 | 必须显示样本量并对小样本视觉降级，否则 n=1 的 100% 会和 n=368 的 48.9% 并排显示 |
| 套牌倾斜 | 367 / 68 / 2 / 1 | 同上 |
| 记录版本 | v3=414, v2=24, 无 v1 | v2 无对手信息，按对手拆分时归入「未指定对手」组而非丢弃 |
| 跨用户重叠 | 35 手被 ≥2 人做过，其中 9 手有分歧 | 同手对比必须做成**自动榜单**，不能让用户手动输编号 |
| 交叉表密度 | 先后手 × 对手 = 30 格，均 13.8 条/格，仅 16/30 达 n≥10 | 交叉视图必须内置多重比较校正 |

**关键性质**：`hand`、`scenario.onPlay`、`opponent.type` 都是 `(deckId, seed, index[, setId])` 的确定性函数，所以同一手牌的先后手与对手是锁死的（实测 370 个手牌各自只见过 1 种对手类型）。

这**不构成混淆**：三条随机流使用互相独立的哈希域（`sha256-fy-v1` / `sha256-play-draw-v1` / `sha256-opponent-v1`，见 `server/core.mjs:58` 的注释与 `tests/opponents.test.mjs` 的断言），因此手牌质量与先后手/对手类型是独立随机分配的，按维度分组比较在结构上等价于随机对照试验。前提是用户不挑选 `index`——实测所有用户都是从 1 连续做到 N，成立。

因此**真正的限制是样本量，不是因果效度**。这决定了置信区间是必需品而非装饰。

## 4. 架构

### 4.1 文件布局

新增：

| 文件 | 职责 |
| --- | --- |
| `analytics.html` | 分析页骨架，根目录，与 `index.html` 同级 |
| `src/analytics.ts` | 页面入口：状态、筛选器、事件、按模块局部渲染 |
| `src/render.ts` | 纯函数：聚合结果 → HTML 字符串。无 DOM 查询、无状态 |
| `src/deck.ts` | 前端版 `km1.` / `kmo1.` 解码 + FNV-1a 令牌 |
| `src/analytics.css` | 分析页样式，复用 `style.css` 的 CSS 变量 |
| `server/stats-core.mjs` | 纯统计原语，**零 import** |
| `tests/stats.test.mjs` | `node --test` 单测 |
| `tests/fixtures/sample.jsonl` | 真实数据切片，作为固定向量 |

修改：

- `vite.config.ts` — 增加 `build.rollupOptions.input` 多页入口
- `tsconfig.json` — 增加 `"allowJs": true`（为了从 `.ts` import `server/stats-core.mjs`）
- `server/core.mjs` — 将 `statistics()` 移出到 `stats-core.mjs`，原地改为 re-export
- `src/app.ts` — 主页增加一个指向分析页的入口链接
- `tests/browser-check.mjs` — 追加分析页烟测

**服务端运行时逻辑零改动**：`server/index.mjs:51-53` 的静态路由已能服务 `dist/` 下任意文件，`.html` 在 MIME 映射中。

### 4.2 为什么统计逻辑放 `server/stats-core.mjs`

两个硬约束共同决定：

1. `npm test` 是 `node --test tests/*.test.mjs`，无法 import `.ts`。要测 TypeScript 就得引入 `tsx`（破坏零依赖）或依赖 `--experimental-strip-types`（实验特性）。
2. 前端不能 import `server/core.mjs`——它 `import { createHash } from 'node:crypto'`（`server/core.mjs:1`），Vite 打浏览器包会失败。

方案：把 `statistics()` 从 `core.mjs` 移到零依赖的 `stats-core.mjs`，`core.mjs` 改为 `export { statistics } from './stats-core.mjs'`。`server/store.mjs` 的 import 无需改动。

收益：前端与服务端的统计口径由同一份代码强制保证一致；将来若要增加服务端聚合接口，逻辑已在服务端可用。

此改动**只搬动 `statistics()`**，不触碰任何哈希、编码、校验逻辑。

### 4.3 待验证的假设

实现第一步必须验证（当前 worktree 未安装 `node_modules`，无法预先确认）：

1. Vite 多页构建产出的 `dist/analytics.html` 能被现有静态路由正确服务
2. 从 `src/*.ts` 跨目录 import `../server/stats-core.mjs` 在 Vite 打包与 `tsc --noEmit` 下均通过

若第 2 条不成立，退路：把纯逻辑写成 `src/stats.mjs`（JS 而非 TS），测试直接 import 它。同样零依赖，代价是丢失 TS 类型。

## 5. 数据流

### 5.1 加载

页面启动 → `GET /api/export` → 逐行 `JSON.parse` → 记录数组。失败显示错误横幅与重试按钮。

### 5.2 多源合并与去重

数据源是一个列表：服务器数据 + 零到多个拖入的 JSONL 文件。合并算法：

1. 按 `id` 去重
2. 按自然键 `(deckId, handKey, scenario.algorithm, scenario.onPlay, opponent.setId, opponent.type, userId)` 去重，保留 `updatedAt` 较大者；相等时保留先加入的

**与 `server/store.mjs:92` 的语义故意不同**：那里遇到内容冲突保留本地并报告，因为是写库；这里是只读探索视图，取新更符合直觉。实现时必须在代码注释中写明这个差异，避免后来者以为是 bug。

### 5.3 前端 deckId 解码

`src/deck.ts` 用 `atob` + `TextDecoder` 解 `km1.` / `kmo1.` 的 base64url 载荷，得到卡牌列表 / 对手集合。**不做**服务端那样的重编码规范性校验（那需要与服务端字节级一致的 `JSON.stringify`，收益不抵风险）——解码失败时该套牌标记为「无法解析的套牌」，不阻断整页。

套牌在 UI 上显示为「套牌 A / B / C」+ 张数 + 前 3 张主牌（按数量降序）。**不引入短标识**，避免与 `server/store.mjs:59` 的 sha256 短标识产生两套概念。

URL hash 需要稳定的套牌令牌，用 FNV-1a 32 位哈希取 8 位十六进制。选 FNV 而非 SHA-256 是因为生产部署是纯 HTTP，`crypto.subtle` 不可用。该令牌**仅用于 URL，不在界面显示**。

## 6. 统计模型

`server/stats-core.mjs` 导出：

| 函数 | 说明 |
| --- | --- |
| `statistics(records)` | 从 `core.mjs` 移入，行为不变 |
| `wilson(k, n, z=1.96)` | → `{p, lo, hi}`。`n=0` 返回 `null` |
| `diffCI(k1,n1,k2,n2,z=1.96)` | 两比例之差的 Wald 区间 → `{diff, lo, hi, se, z}` |
| `bonferroniZ(m, alpha=0.05)` | m 次同时比较时的 z 阈值。`m` = 该视图中实际展示的比较次数（交叉表中即行数，每行是一次「先手 vs 后手」比较），不是组数的两两组合数 |
| `aggregate(records, keyFn)` | 按键分组 → `[{key, ...statistics(sub), ci}]` |
| `crosstab(records, rowKeyFn, colKeyFn)` | 二维交叉 → 行 × 列的单元格与每行差值 |
| `mergeRecords(lists)` | 5.2 的合并去重 |
| `disagreements(records, minUsers=2)` | 同场景 ≥minUsers 人的手牌组，附分歧度 |

口径规则（沿用 `statistics()`，保证与主页一致）：

- 星级各档与「未评分」占比的分母 = **全部 Keep**
- 平均分、中位数只计算**已评分的 Keep**
- Mulligan 的 `rating` 恒为 `null`（服务端 `store.mjs:30` 已强制）

**分歧度**定义：`dissent = 2 * min(K, M) / n`，取值 [0, 1]，一致时为 0，五五开时为 1。

**多重比较**：交叉视图中同时展示 ≥3 次比较时，显著性判定使用 `bonferroniZ(m)` 而非固定 1.96（`m` 取该视图当前实际渲染的行数，折叠的行不计入），并在模块横幅中说明校正后的阈值。这是硬性规则，不是可选开关——实测数据里 15 组交叉比较会产生 2 个未校正的「显著」结果，其中 1 个的正态近似已失效（区间上界溢出到 +109%）。

## 7. UI

### 7.1 布局

单列纵向，无标签页。筛选栏 sticky 吸顶。每个模块一个独立渲染函数，筛选变化只重算受影响的模块——**不复制主页 `src/app.ts:43` 的全页 `innerHTML` 重绘模式**，那会在有筛选控件的界面上丢失焦点。

所有图形（区间条、堆叠条、星级条、交叉表色块、分歧条）使用 **CSS + HTML**，不使用 SVG。整个设计没有需要坐标系的图表。若未来增加评分密度图或散点图，届时再引入 SVG。

> 说明：此项与设计讨论中先前选定的「手写内联 SVG + CSS」不同。交叉表定稿后确认全部图形都是条 / 格 / 线，SVG 不产生收益。审阅时若不同意可改回。

### 7.2 筛选栏

- 数据源：服务器数据 + 拖入文件列表（可逐个移除）
- 用户多选（chips，显示各自记录数），默认全选
- 套牌多选（chips，显示张数与记录数），默认全选
- 先后手：全部 / 先手 / 后手
- 对手类型多选（含「未指定对手」），默认全选
- 拆分依据：不拆分 / 用户 / 套牌 / 先后手 / 对手类型
- 命中计数与重置

### 7.3 模块

**① 概览** — 记录数、Keep 率（带区间）、均分与中位数、已评分数；K/M 堆叠条；星级分布 6 行。

**② 分面对比**（可变视角，跟随「拆分依据」）— 「不拆分」时退化为单组，即当前筛选结果整体。每组一行：组名、Keep 率横条 + Wilson 区间线 + 观测点、比例、n。可按 Keep 率 / 样本量 / 名称排序。`n < 10` 的行整行灰显并标注。

**③ 维度影响**（固定视角，不受「拆分依据」影响）
- 3a 先后手对照：两行区间条 + 差值及其 95% 区间 + 结论句
- 3b 交叉表：先后手 × 交叉维度。交叉维度下拉：`无 / 对手类型 / 用户 / 套牌`，默认对手类型。每行两个色块（先手/后手 Keep 率，色深随比例）+ 差值点与区间（零点竖线）+ n。任一格 `n < 10` 时整行灰显。顶部横幅给出 Bonferroni 校正后的结论。

② 与 ③ 的分工是有意的：② 跟随下拉切换，③ 始终显示总体维度效应，使「整合看」与「对比看」不互相挤占。

**④ 同手分歧榜** — 在当前筛选范围内，按场景键 `(deckId, handKey, scenario, opponent)` 分组，保留 ≥2 个不同 `userId` 的组，按分歧度降序。行内显示七张牌摘要、场景、人数、分歧条；展开为「用户 × 决策」矩阵（含各自星级）。

提供「忽略对手集合差异」开关，勾选后分组键退化为 `(deckId, handKey, scenario)`——用于把同一手牌下开了对手集合与没开的记录放在一起比。默认不勾选。

### 7.4 URL hash

格式：`#u=<用户名逗号分隔>&d=<套牌令牌逗号分隔>&sc=play|draw&op=<对手类型逗号分隔>&split=<维度>&x=<交叉维度>&sort=<排序>`

取值：

- `sc`：`play` | `draw`；缺省表示不筛选
- `split`：`none` | `user` | `deck` | `turn` | `opponent`
- `x`：`none` | `opponent` | `user` | `deck`
- `sort`：`rate` | `n` | `name`
- `u` / `d` / `op` 缺省表示全选；显式给出空值（如 `&u=`）视为无效并按全选处理
- 值做 `encodeURIComponent`
- hash 引用了当前数据集中不存在的用户/套牌/对手类型 → 忽略该项，其余照常应用
- 拖入的本地文件无法编码进 hash；若当前含本地文件，hash 中标记 `&local=1`，加载时提示「此链接的部分数据来自本地文件，接收方看到的结果可能不同」
- 筛选变化用 `history.replaceState` 更新 hash，不产生历史条目

### 7.5 响应式与无障碍

- 390px 宽下不得出现横向滚动（对齐 `tests/browser-check.mjs` 对主页的同一断言）
- 筛选栏在窄屏折叠为可展开区块
- 所有插值经过与 `src/app.ts:26` 同款的 `esc()`
- 色块的含义不只靠颜色传达，同时显示数值文本

## 8. 错误处理

主线：**局部降级，绝不整页崩**。

| 情况 | 行为 |
| --- | --- |
| `/api/export` 请求失败 | 错误横幅 + 重试按钮 |
| 拖入文件超过 20 MB | 拒绝并提示（对齐 `src/app.ts:140`） |
| 拖入的 JSONL 有坏行 | **逐行跳过并报告行号与跳过数**，能读多少读多少 |
| `deckId` 解码失败 | 该套牌显示为「无法解析的套牌」，其余照常 |
| 筛选后 0 条 | 空状态文案 |
| 无 ≥2 人重叠的手牌 | 模块 ④ 显示空状态并说明原因 |
| hash 含未知引用 | 忽略该项 |

**渲染函数不得放在 `finally` 块中调用**。主页 `src/app.ts:42` 的 `task()` 在 `finally` 里调 `render()`，导致渲染异常绕过所有错误处理、留下半绘制的 DOM 且无提示。分析页不复制这个模式。

## 9. 测试

`tests/stats.test.mjs`（`node --test`，零依赖）：

- `wilson` 边界：`k=0,n=1` → 上界 79.3%；`k=n`；`n=0` 返回 `null`
- `diffCI` 与 `bonferroniZ` 的已知值
- `mergeRecords`：用 `tests/fixtures/` 的两个切片验证子集合并（368 ⊂ 438 → 438）
- `aggregate` / `crosstab`：v2 记录归入「未指定对手」组；空组不产生 `NaN`
- `disagreements`：分歧度计算、`minUsers` 阈值、一致组排在后面
- 与 `statistics()` 的口径一致性断言
- 边界：空输入、单条输入、全 Mulligan（无任何评分）

**固定向量**：`tests/fixtures/sample.jsonl` 存放真实数据切片，锁住 438 条 / 221 Keep / 50.5% / 先后手 +13.2pp 等已知数值，使任何口径改动立即触发失败。

`tests/browser-check.mjs` 追加：加载分析页 → 切换拆分依据 → URL hash 往返还原 → 390px 无横向溢出。

`npm run build` 必须产出 `dist/analytics.html`。

## 10. 实现顺序

1. 验证 4.3 的两个假设（Vite 多页 + 跨目录 import）——**不通过则先切换到退路方案再继续**
2. `server/stats-core.mjs`：搬 `statistics()`，加统计原语；`server/core.mjs` 改 re-export；跑 `npm test` 确认现有 15 个测试全绿
3. `tests/stats.test.mjs` + fixtures，TDD 方式补齐统计原语
4. `src/deck.ts` + 数据加载与合并
5. `analytics.html` + `src/analytics.ts` 骨架 + 筛选栏
6. 模块 ① → ② → ③ → ④，每个模块的渲染函数先写测试可覆盖的纯函数部分
7. URL hash
8. 拖入 JSONL
9. `browser-check.mjs` 追加烟测；390px 检查
10. 主页入口链接

每步结束跑 `npm test` 与 `npm run build`。

## 11. 已知限制

- 前端全量聚合在约 1 万条记录（≈19 MB 导出）以上首屏会明显变慢。届时的解法是新增一个「瘦」导出接口（把 `deckId`/`setId` 提为字典引用），聚合仍留在前端。
- 分析页读取 `/api/export`，与该接口一样不做鉴权，沿用现有「可信测试者」前提。
- 交叉视图在当前数据规模下几乎必然得出「样本不足以分辨」的结论。这是数据的真实状态，不是功能缺陷。若要真正测量对手类型的影响，产品侧的做法是**用不同的对手集合标识重放同一段起手编号**——手牌与先后手由 `(deckId, seed, index)` 锁死不变，只有对手会变，那才是配对实验。
