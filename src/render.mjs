// 纯渲染：聚合结果 -> HTML 字符串。无 DOM 查询、无状态、无副作用，
// 因此可以被 node --test 直接断言。所有图形用 CSS + HTML，不使用 SVG（spec §7.1）。

import { deckCards, deckSummary } from './deck.mjs';
import { statistics, wilson, aggregate, groupKeys, crosstab, diffCI, bonferroniZ, disagreements, sortDisagreements, disagreementRates, RATING_SPREAD_MIN } from '../server/stats-core.mjs';

export const esc = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 分组令牌 -> 中文文案。令牌由 stats-core 的 groupKeys 产生，界面措辞只在这里出现。
export const TURN_LABEL = { play: '先手', draw: '后手', unknown: '未记录先后手' };
export const opponentLabel = type => type === 'none' ? '未指定对手' : type;
// name 正常情况下是字符串（parseJsonl 与服务端都已校验），但这里仍需健壮化：
// data.ts 校验的是拖入文件的入口，防不住其他调用路径构造出的坏数据，一旦
// name.startsWith 抛出 TypeError，会在 analytics.ts 的 root.innerHTML 赋值之前
// 中断渲染，DOM 停在旧内容且事件不再重新绑定——只能刷新页面恢复（spec §8 要求
// 局部降级，绝不整页崩）。非字符串输入在此转成可显示的文本而不抛错。
export const userLabel = name => typeof name === 'string'
  ? (name.startsWith('anon:') ? '旧匿名 ' + name.slice(5, 13) : name)
  : String(name);

const chip = (group, value, text, on, title = '') =>
  `<button class="chip" data-chip="${esc(group)}" data-value="${esc(value)}" data-chip-on="${on ? 1 : 0}"${
    title ? ` title="${esc(title)}"` : ''}>${esc(text)}</button>`;

// 套牌摘要解析失败不得阻断整页——降级为「无法解析」（spec §8）。
const safeSummary = deckId => { try { return deckSummary(deckId); } catch { return null; } };

const option = (value, text, current) =>
  `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(text)}</option>`;

// open: 窄屏折叠 / 宽屏展开的初始态，由调用方通过 window.matchMedia 决定后传入
// （spec §7.5）。render.mjs 必须保持纯函数，不能自己读 window，因此这个布尔值
// 只能是参数，不能在这里计算。默认 true 是为了不 breaking 未显式传参的调用方
// （例如既有测试），并非对屏宽的假设。
// 折叠区标题文案。analytics.ts 在筛选变化时就地更新这段文字（不重建筛选栏 DOM，
// 否则会丢焦点），所以文案必须只有这一处定义。
// 摘要只说需要被读到的信息：默认全选时它不该占用注意力，被排除了什么才是重点。
export const filterSummaryText = (on, total) =>
  on >= total ? '筛选条件 · 全部包含' : `筛选条件 · 已排除 ${total - on} 项`;

// 套牌详情：完整卡表 + 可复制的 deckId。
// 只展示原始数据，不做任何推导性描述——线上页面不应依赖自动生成的文字。
export function renderDeckDetail(deckId) {
  let cards;
  try { cards = deckCards(deckId); }
  catch { return `<div class="deck-detail"><p class="muted small">套牌标识无法解析，无法显示卡表。</p></div>`; }
  const sorted = [...cards].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return `<div class="deck-detail">
    <div class="deck-cards">${sorted.map(([n, c]) => `<div class="deck-row"><span>${esc(n)}</span><b>${c}</b></div>`).join('')}</div>
    <p class="flabel">套牌标识（deckId）· 跨部署复现用</p><code class="deckid">${esc(deckId)}</code>
  </div>`;
}

const deckToggle = (deckId, open) =>
  `<button class="deck-toggle" data-deck-expand="${esc(deckId)}" aria-expanded="${open}" title="查看这副牌的完整卡表">${open ? '收起' : '详情'}</button>`;

export const DECK_NAME_MAX = 40;
// 清单里默认露出的行数，其余滚动。5 行足以覆盖绝大多数会话，又不至于把下面的模块推走。
export const DECK_ROWS_VISIBLE = 5;

// 套牌清单：一次列出全部套牌。字母只是显示序号，deckId 才是唯一标识。
// editingDeck 为正在重命名的 deckId；defaultLabelOf 给出「套牌 A」这类序号名，
// 用作输入框 placeholder 与「已改名」时的对照，deckLabelOf 则是实际显示名。
export function renderDeckList(desc, deckLabelOf, expandedDeck = '', editingDeck = '', defaultLabelOf = deckLabelOf) {
  if (!desc.decks.length) return `<section class="card"><h2>套牌</h2><p class="muted">当前数据集里没有套牌。</p></section>`;
  const expanded = desc.decks.find(d => d.deckId === expandedDeck);
  const row = d => {
    const sum = safeSummary(d.deckId);
    const open = d.deckId === expandedDeck;
    const shown = deckLabelOf(d.deckId), fallback = defaultLabelOf(d.deckId);
    const name = d.deckId === editingDeck
      ? `<input class="deck-rename" data-deck-rename-input="${esc(d.deckId)}" value="${esc(shown === fallback ? '' : shown)}"
           placeholder="${esc(fallback)}" maxlength="${DECK_NAME_MAX}" aria-label="重命名套牌">`
      : `<span class="deck-name">${esc(shown)}</span>${shown === fallback ? '' : `<small class="muted">${esc(fallback)}</small>`}
         <button class="deck-rename-btn" data-deck-rename="${esc(d.deckId)}" title="重命名（留空恢复默认）">✎</button>`;
    return `<div class="drow${open ? ' open' : ''}" data-deck-row="${esc(shown)}">
      <span class="nm">${name}</span>
      <span class="mono">${sum ? `${sum.kinds} 种 / ${sum.total} 张` : '无法解析'}</span>
      <span class="mono">${d.count} 条</span>
      ${deckToggle(d.deckId, open)}<span></span></div>`;
  };
  return `<section class="card"><h2>套牌</h2>
    <p class="note" style="border-top:0;padding-top:0;margin-top:0">可以给套牌改名，名字只存在本浏览器。未改名时显示按记录数排的序号，数据集变化时序号可能重排；<b>deckId 才是唯一标识</b>，跨部署复现同一手牌要用它。</p>
    <div class="drow dhead"><span>套牌</span><span>卡牌</span><span>记录数</span><span></span><span></span></div>
    <div class="dscroll"${desc.decks.length > DECK_ROWS_VISIBLE ? ` style="max-height:${DECK_ROWS_VISIBLE * 2.1}rem;overflow-y:auto"` : ''}>${
      desc.decks.map(row).join('')}</div>
    ${expanded ? renderDeckDetail(expanded.deckId) : ''}
    ${desc.decks.length > DECK_ROWS_VISIBLE ? `<p class="note">共 ${desc.decks.length} 副套牌，上方列表可滚动。</p>` : ''}
  </section>`;
}

export function renderFilterBar(desc, filters, deckLabelOf, open = true) {
  const on = (list, value) => list === null || list.includes(value);
  const chipTotal = desc.users.length + desc.decks.length + desc.opponents.length;
  const chipOn = desc.users.filter(u => on(filters.users, u.name)).length +
    desc.decks.filter(d => on(filters.decks, d.token)).length +
    desc.opponents.filter(o => on(filters.opponents, o.type)).length;
  return `<div class="filters">
    <details class="fchips"${open ? ' open' : ''}>
      <summary>${esc(filterSummaryText(chipOn, chipTotal))}</summary>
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
    </details>
    <div class="fgroup fcontrols">
      <label>先后手<select id="f-turn">${option('', '全部', filters.turn ?? '')}${option('play', '先手', filters.turn ?? '')}${option('draw', '后手', filters.turn ?? '')}</select></label>
      <label>拆分依据<select id="f-split">${[['none', '不拆分'], ['user', '按用户'], ['deck', '按套牌'], ['turn', '按先后手'], ['opponent', '按对手类型']].map(([v, t]) => option(v, t, filters.split)).join('')}</select></label>
      <label>交叉维度<select id="f-cross">${[['none', '不交叉'], ['opponent', '按对手类型'], ['user', '按用户'], ['deck', '按套牌']].map(([v, t]) => option(v, t, filters.cross)).join('')}</select></label>
      <label>排序<select id="f-sort">${[['rate', 'Keep 率'], ['n', '样本量'], ['name', '名称']].map(([v, t]) => option(v, t, filters.sort)).join('')}</select></label>
      <button id="f-reset" class="quiet">重置筛选</button>
    </div>
  </div>`;
}

export const pct = x => x === null || x === undefined || Number.isNaN(x) ? '—' : (x * 100).toFixed(1) + '%';
export const fmtCI = ci => ci ? `95% [${(ci.lo * 100).toFixed(1)}, ${(ci.hi * 100).toFixed(1)}]` : '样本不足';
const num = (x, digits = 2) => x === null || x === undefined || Number.isNaN(x) ? '—' : x.toFixed(digits);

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

export function renderFacets(records, split, sort, deckLabelOf, expandedDeck = '') {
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
    ${labelled.map(r => {
      const openDeck = split === 'deck' && r.key === expandedDeck;
      return `<div class="frow${split === 'deck' ? ' has-deck' : ''}" data-facet="${esc(r.label)}">
      <span class="nm">${esc(r.label)}${r.total < LOW_SAMPLE ? ' <em class="warn">n&lt;10</em>' : ''}${
        split === 'deck' ? ' ' + deckToggle(r.key, openDeck) : ''}</span>
      ${intervalBar(r.ci, r.total < LOW_SAMPLE)}
      <span class="mono">${pct(r.total ? r.keep / r.total : null)}</span>
      <span class="mono">${r.total}</span>
      <span class="mono">${num(r.average)}</span></div>${openDeck ? renderDeckDetail(r.key) : ''}`;
    }).join('')}
    <p class="note">粗点是观测比例，横线是 95% Wilson 区间。区间重叠即表示两组在统计上分不开。n &lt; ${LOW_SAMPLE} 的分组已灰显。</p>
  </section>`;
}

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
    <p class="note${solid ? ' good' : ''}">先手比后手${d.diff >= 0 ? '高' : '低'} ${Math.abs(d.diff * 100).toFixed(1)} 个百分点（差值 ${signed(d.diff)}），95% 区间 [${signed(d.lo)}, ${signed(d.hi)}]${
      solid ? '，不含 0 —— 这个差异站得住。' : '，跨过 0 —— 当前样本还分不出差别。'}
    先后手由独立哈希域随机分配（sha256-play-draw-v1），与手牌质量独立，因此这是随机化对照而非相关性巧合。</p></section>`;
}

export function renderCross(records, cross, deckLabelOf, expandedDeck = '') {
  if (cross === 'none') return `<section class="card"><h2>维度影响 · 交叉</h2><p class="muted">未启用交叉维度。</p></section>`;
  const rows = crosstab(records, groupKeys[cross], groupKeys.turn, ['play', 'draw'])
    .sort((a, b) => (b.diff?.diff ?? -Infinity) - (a.diff?.diff ?? -Infinity));
  if (!rows.length) return `<section class="card"><h2>维度影响 · 交叉</h2><p class="muted">当前筛选下没有可交叉的数据。</p></section>`;
  // spec §6：m 取该视图当前实际渲染的行数（折叠的行不计入）——机械规则，
  // 不对任何行（含 'none' 这种对手信息缺失的兜底桶，以及 z 无法判定的退化行）
  // 做额外排除。m 因此等于 rows.length，不是 testable.length：z===null 的行仍然
  // 占了交叉表里的一行，只是不可能成为 survivor（见下面 survivors 的过滤）。
  const testable = rows.filter(r => r.diff && r.diff.z !== null);
  const comparisons = rows.length;
  const threshold = comparisons ? bonferroniZ(comparisons) : null;
  // 通过校正阈值还不够：Bonferroni 只管多重比较，管不了正态近似本身是否成立。
  // 任一格 n < LOW_SAMPLE 时 Wald 区间不可信（本数据集里最极端的一行区间上界
  // 溢出到 +109%），因此不计入「通过」，与该行被灰显为「n<10」的视觉约定保持一致。
  const survivors = testable.filter(r => !r.cells.some(c => c.total < LOW_SAMPLE) && Math.abs(r.diff.z) >= threshold);
  const label = key => cross === 'deck' ? deckLabelOf(key) : cross === 'opponent' ? opponentLabel(key) : userLabel(key);
  // 色块深浅随 Keep 率。用的是全页填充色 #dfe9df 所对应的那支绿：
  // rgba(118,166,46,.35) 叠在白底上正好得到 #dfe9df，所以 Keep 率 100% 的格子
  // 与别处的 .fill 完全同色——是同一种绿的不同强度，而不是另起一套配色。
  const cell = c => `<span class="cellv${c.total < LOW_SAMPLE ? ' low-sample' : ''}" data-cell-n="${c.total}"
    style="background:rgba(164,192,164,${c.total ? (c.keep / c.total * 0.35).toFixed(3) : 0})">${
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
      const openDeck = cross === 'deck' && r.key === expandedDeck;
      return `<div class="crow${low ? ' low-sample' : ''}" data-cross-row="${esc(label(r.key))}">
        <span class="nm">${esc(label(r.key))}${low ? ' <em class="warn">n&lt;10</em>' : ''}${
          cross === 'deck' ? ' ' + deckToggle(r.key, openDeck) : ''}</span>
        ${cell(r.cells[0])}${cell(r.cells[1])}
        <div class="track diff">${d ? `<div class="dfill" style="left:${Math.min(50, clamp(d.diff))}%;width:${Math.abs(clamp(d.diff) - 50)}%"></div><div class="zero"></div>
          <div class="ci" style="left:${clamp(d.lo)}%;width:${clamp(d.hi) - clamp(d.lo)}%"></div>
          <div class="cap" style="left:${clamp(d.lo)}%"></div><div class="cap" style="left:${clamp(d.hi)}%"></div>
          <div class="dot" style="left:${clamp(d.diff)}%"></div>` : '<div class="zero"></div>'}</div>
        <span class="mono">${d ? signed(d.diff) : '—'}</span></div>${openDeck ? renderDeckDetail(r.key) : ''}`;
    }).join('')}
    <p class="note">左侧色块深浅随 Keep 率；右侧填充自零点延伸到差值，圆点是差值，横线是 95% 区间，竖线是零点 —— 区间压住竖线即分不出差别。刻度范围 ±70 个百分点。<br>
    想真正测量对手影响：换一个对手集合标识重放同一段起手编号。手牌与先后手由 (deckId, seed, index) 锁死不变，只有对手会变，那才是配对实验。</p>
  </section>`;
}

// handKey 是排序后七张牌的 JSON 数组字符串。解析失败时退回原文（已转义）。
const handNames = handKey => { try { const a = JSON.parse(handKey); return Array.isArray(a) ? a : [handKey]; } catch { return [handKey]; } };

// ignoreOpponent 模式下同一分歧组会把不同对手集合的记录合并到一起，
// 因此场景摘要不能只看首条记录（sample）的对手——那样在混合数据下会显示
// 一个误导性的单一标签，甚至在 sample.opponent 恰好缺失时钉死成「未指定
// 对手」，掩盖组内其实存在明确对手的事实。这里如实反映组内去重后的对手构成：
// 只有一种时与原文案相同；2~3 种全部列出；更多则折叠为计数，避免摘要过长。
// 对手类型名来自导入数据，是注入面，逐个经 opponentLabel 后仍需随外层 esc() 转义。
const opponentComposition = records => {
  const types = [...new Set(records.map(r => r.opponent ? r.opponent.type : 'none'))];
  if (types.length === 1) return opponentLabel(types[0]);
  if (types.length <= 3) return types.map(opponentLabel).join(' / ');
  return `${types.length} 种对手`;
};

// deckLabelOf 是 (deckId) => 可读标签 的闭包，由页面注入；
// 这里不直接接受标签 Map，因为 Map 的键是 FNV 令牌而非 deckId。
export const DISAGREEMENT_SORTS = [['any', '任一种分歧'], ['dissent', '决策分歧'], ['spread', '评分极差'], ['users', '人数']];

const pctInt = x => (x * 100).toFixed(0) + '%';
// 评分区间：极差为 0 时只显示那一个星级，不足两个已评分 Keep 时为 —
const ratingCell = r => r.ratingRange === null || r.ratedKeeps < 2 ? '—'
  : r.ratingRange[0] === r.ratingRange[1] ? `${r.ratingRange[0]}★`
  : `${r.ratingRange[0]}–${r.ratingRange[1]}★`;

export function renderDisagreements(records, ignoreOpponent, deckLabelOf, sort = 'any') {
  const all = disagreements(records, { ignoreOpponent });
  const head = `<section class="card"><h2>同手分歧榜</h2>
    <div class="dbar">
      <label class="toggle"><input type="checkbox" id="d-ignore-opponent"${ignoreOpponent ? ' checked' : ''}> 忽略对手集合差异</label>
      <label class="toggle">排序<select id="d-sort">${DISAGREEMENT_SORTS.map(([v, t]) => option(v, t, sort)).join('')}</select></label>
    </div>`;
  if (!all.length) {
    return `${head}<p class="muted">当前筛选下还没有被两人以上评价过的同一手牌。需要至少两位用户对相同套牌、相同起手编号做出决定。</p></section>`;
  }
  const rows = sortDisagreements(all, sort);
  const rate = disagreementRates(all);
  return `${head}
    <div class="stats drates">
      <div class="stat"><b>${rate.overlap}</b><small>手有重叠 · 被 ≥2 人评价过</small></div>
      <div class="stat"><b>${pctInt(rate.decided / rate.overlap)}</b><small>决策分歧 · ${rate.decided} / ${rate.overlap} 手有人留有人调</small></div>
      <div class="stat"><b>${rate.rateable ? pctInt(rate.rated / rate.rateable) : '—'}</b><small>评分分歧 · ${rate.rated} / ${rate.rateable} 手极差 ≥${RATING_SPREAD_MIN}★</small></div>
    </div>
    <p class="note" style="border-top:0;padding-top:0;margin-top:0">两个分歧率的<b>分母不同</b>：决策分歧以全部重叠手牌为分母，评分分歧只以「有两个以上已评分 Keep」的手牌为分母。一手牌若 K/M 分裂，选调度的人不留评分，就凑不够评分样本——所以两类分歧覆盖的基本是不同的手牌，不能相加。</p>
    <div class="scene shead"><span>七张牌</span><span>场景</span><span class="mono">人数</span><span class="mono">评分</span><span class="mono">决策分歧</span><span>K / M</span></div>
    ${rows.map(r => {
      const names = handNames(r.sample.handKey);
      const scene = [TURN_LABEL[r.sample.scenario ? (r.sample.scenario.onPlay ? 'play' : 'draw') : 'unknown'],
                     opponentComposition(r.records)].join(' · ');
      return `<details class="scene" data-scene="${esc(r.sample.handKey)}" data-dissent="${r.dissent.toFixed(4)}" data-spread="${r.ratingSpread ?? ''}">
        <summary><span class="hand">${names.slice(0, 3).map(esc).join(' / ')}${names.length > 3 ? ` …${names.length} 张` : ''}</span>
          <span class="mono scene-when">${esc(scene)}</span><span class="mono">${r.users} 人</span>
          <span class="mono${r.ratingSpread !== null && r.ratingSpread >= RATING_SPREAD_MIN ? ' spread-hi' : ''}">${ratingCell(r)}</span>
          <span class="mono">${r.dissent > 0 ? pctInt(r.dissent) : '—'}</span>
          <span class="split"><i class="k" style="width:${r.keep / r.total * 100}%"></i><i class="m" style="width:${r.mulligan / r.total * 100}%"></i></span></summary>
        <p class="handfull">${names.map(esc).join(' / ')}</p>
        <p class="muted small">${esc(deckLabelOf(r.sample.deckId))}</p>
        <div class="matrix">${r.records.map(x => `<div class="cell">
          <div class="mono small">${esc(userLabel(x.userName ?? ('anon:' + x.userId)))}</div>
          <b class="${x.decision === 'K' ? 'k' : 'm'}">${x.decision === 'K' ? 'Keep' : 'Mulligan'}${x.rating ? ' · ' + esc(x.rating) + ' ★' : ''}</b></div>`).join('')}</div>
      </details>`;
    }).join('')}
  </section>`;
}

// 数据源条：部署源 + 每个拖入的本地文件。只有本地源可移除（部署源是基线，不可撤销）。
// 文件名来自用户选择的文件系统，是注入面，必须经 esc()。
export function renderSources(sources) {
  return `<div class="sources">
    ${sources.map((s, i) => `<span class="chip source">${esc(s.name)} · ${s.records.length} 条${
      s.local ? `<button data-remove-source="${i}" title="移除">×</button>` : ''}</span>`).join('')}
    <button id="add-source" class="chip">＋ 拖入或选择 JSONL</button>
    <input type="file" id="source-file" accept=".jsonl,.ndjson,.json" hidden multiple>
  </div>`;
}
