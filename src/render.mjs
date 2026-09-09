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
