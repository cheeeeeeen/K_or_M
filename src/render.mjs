// 纯渲染：聚合结果 -> HTML 字符串。无 DOM 查询、无状态、无副作用，
// 因此可以被 node --test 直接断言。所有图形用 CSS + HTML，不使用 SVG（spec §7.1）。

import { deckSummary } from './deck.mjs';
import { statistics, wilson, aggregate, groupKeys } from '../server/stats-core.mjs';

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
