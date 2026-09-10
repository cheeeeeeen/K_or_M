// 先引主应用的设计系统（字体、调色板、按钮、焦点环），analytics.css 只在其上做增补，
// 这样分析页与实验台是同一套视觉语言而不是两套。
import './style.css';
import './analytics.css';
import { fnv1a } from './deck.mjs';
import { emptyFilters, applyFilters, describeDataset, availableOf, decodeHash, encodeHash } from './filters.mjs';
import { esc, DECK_NAME_MAX, filterSummaryText, renderFilterBar, renderOverview, renderFacets, renderTurnOrder, renderCross, renderDeckList, renderDisagreements, renderSources } from './render.mjs';
import { loadServerRecords, readSourceFile, combine, type Record_, type Source } from './data';

const root = document.querySelector<HTMLDivElement>('#analytics')!;
let sources: Source[] = [];
let filters = emptyFilters();
let deckLabels = new Map<string, string>();
let ignoreOpponent = false;
let notice = '';
// 跨重绘保留的界面状态。#modules 每次筛选变化都会重建，这两项负责让用户
// 已经展开的东西不被重建吞掉（见 spec §7.1 对局部重绘的要求）。
const openScenes = new Set<string>();
let expandedDeck = '';
let editingDeck = '';
let disagreementSort = 'any';
// 自定义套牌名，键是 deckId 的 FNV 令牌。只存在本浏览器——它是这位使用者的私人标注，
// 不属于数据集本身，也不会随 JSONL 交换出去。
const DECK_NAMES_KEY = 'km-deck-names';
let deckNames = new Map<string, string>();

let desc: ReturnType<typeof describeDataset>;
let shown: Record_[] = [];
let total = 0;

const dataset = () => combine(sources);
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const hasLocal = () => sources.some(s => s.local);

function loadDeckNames() {
  try { deckNames = new Map(Object.entries(JSON.parse(localStorage.getItem(DECK_NAMES_KEY) || '{}') as Record<string, string>)); }
  catch { deckNames = new Map(); }
}
function saveDeckNames() {
  try { localStorage.setItem(DECK_NAMES_KEY, JSON.stringify(Object.fromEntries(deckNames))); } catch { /* 隐私模式下写入会抛错，忽略即可 */ }
}

// 渲染层一律按 deckId 取标签；deckLabels 的键是 URL 令牌，只在这里做一次转换。
const defaultLabelOf = (deckId: string) => deckLabels.get(fnv1a(deckId)) || deckId.slice(0, 12);
// 自定义名优先。所有模块都经由这个闭包取标签，所以改名会自动传播到分面、交叉表与分歧榜。
const deckLabelOf = (deckId: string) => deckNames.get(fnv1a(deckId)) || defaultLabelOf(deckId);

function computeState() {
  const all = dataset();
  desc = describeDataset(all, fnv1a);
  deckLabels = new Map(desc.decks.map((d, i) => [d.token, '套牌 ' + String.fromCharCode(65 + i)]));
  shown = applyFilters(all, filters, fnv1a);
  total = all.length;
}

// 外壳只挂载一次。header 与其中的「重新计算」按钮此后不再被重建，
// 所以它们的事件只需绑定一次，也不会在重绘中丢焦点。
function mount() {
  root.innerHTML = `<header class="ahead"><a href="/">← 返回实验台</a><h1>分析控制台</h1>
    <button id="recompute" class="quiet" title="重新读取部署数据并重算全部视图">重新计算</button>
    <span class="count"></span></header>
    <div id="sources"></div>
    <div id="notices"></div>
    <div id="filter-bar"></div>
    <div id="modules"></div>`;
  el('recompute')!.onclick = () => void recompute();
}

function paintCount() {
  const c = root.querySelector('.ahead .count');
  // 全选时两个数字相等，`438 / 438` 只是噪音——直接说总数。
  if (c) c.textContent = shown.length === total ? `全部 ${total} 条决定` : `${shown.length} / ${total} 条决定`;
}

function paintSources() {
  el('sources')!.innerHTML = renderSources(sources);
  el('notices')!.innerHTML =
    (notice ? `<p class="note">${esc(notice)}</p>` : '') +
    (hasLocal() ? '<p class="note warn-banner">当前结果含本地文件数据，分享此链接时对方看到的结果可能不同。</p>' : '');
  const fileInput = el<HTMLInputElement>('source-file'), addBtn = el('add-source');
  if (addBtn && fileInput) {
    addBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => { void ingest([...(fileInput.files || [])]); fileInput.value = ''; };
  }
  root.querySelectorAll<HTMLButtonElement>('[data-remove-source]').forEach(b => {
    b.onclick = () => { sources.splice(Number(b.dataset.removeSource), 1); paintAll(); };
  });
}

// 筛选栏整体重建。只在数据集本身变化（首次加载、增删数据源、重新计算）时调用——
// 筛选变化走 syncFilters()，不碰 DOM 结构，否则点 chip 会丢焦点、折叠区会塌陷。
function paintFilters() {
  // spec §7.5：筛选栏窄屏折叠。render.mjs 必须保持纯函数（无 window），
  // 所以宽窄判定在这里做，只把结果布尔值传进去。
  const open = window.matchMedia('(min-width: 641px)').matches;
  el('filter-bar')!.innerHTML = renderFilterBar(desc, filters, deckLabelOf, open);
  root.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach(b => {
    b.onclick = () => {
      const group = b.dataset.chip!, value = b.dataset.value!;
      if (group === 'user') toggle('users', desc.users.map(u => u.name), value);
      if (group === 'deck') toggle('decks', desc.decks.map(d => d.token), value);
      if (group === 'opponent') toggle('opponents', desc.opponents.map(o => o.type), value);
    };
  });
  const sel = (id: string, key: 'turn' | 'split' | 'sort' | 'cross') => {
    const e = el<HTMLSelectElement>(id);
    if (e) e.onchange = () => { filters = { ...filters, [key]: e.value || null }; paintFiltered(); };
  };
  sel('f-turn', 'turn'); sel('f-split', 'split'); sel('f-sort', 'sort'); sel('f-cross', 'cross');
  const reset = el('f-reset');
  if (reset) reset.onclick = () => { filters = emptyFilters(); paintFiltered(); };
}

// 就地同步筛选栏状态：只改属性与文本，不动 DOM 结构。
function syncFilters() {
  const on = (list: string[] | null, v: string) => list === null || list.includes(v);
  let count = 0, chips = 0;
  root.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach(b => {
    const g = b.dataset.chip!, v = b.dataset.value!;
    const list = g === 'user' ? filters.users : g === 'deck' ? filters.decks : filters.opponents;
    const isOn = on(list, v);
    b.dataset.chipOn = isOn ? '1' : '0';
    chips++; if (isOn) count++;
  });
  const summary = root.querySelector('.fchips > summary');
  if (summary) summary.textContent = filterSummaryText(count, chips);
  const setSel = (id: string, value: string) => { const e = el<HTMLSelectElement>(id); if (e) e.value = value; };
  setSel('f-turn', filters.turn ?? ''); setSel('f-split', filters.split);
  setSel('f-cross', filters.cross); setSel('f-sort', filters.sort);
}

function paintModules() {
  const box = el('modules')!;
  box.innerHTML = renderDeckList(desc, deckLabelOf, expandedDeck, editingDeck, defaultLabelOf)
    + renderOverview(shown)
    + renderFacets(shown, filters.split, filters.sort, deckLabelOf, expandedDeck)
    + renderTurnOrder(shown)
    + renderCross(shown, filters.cross, deckLabelOf, expandedDeck)
    + renderDisagreements(shown, ignoreOpponent, deckLabelOf, disagreementSort);
  // 恢复展开态：重建后的 <details> 默认收起，按记下的集合还原。
  box.querySelectorAll<HTMLDetailsElement>('[data-scene]').forEach(d => { d.open = openScenes.has(d.dataset.scene!); });
  box.querySelectorAll<HTMLDetailsElement>('[data-scene]').forEach(d => {
    d.ontoggle = () => { d.open ? openScenes.add(d.dataset.scene!) : openScenes.delete(d.dataset.scene!); };
  });
  box.querySelectorAll<HTMLButtonElement>('[data-deck-expand]').forEach(b => {
    b.onclick = () => { const id = b.dataset.deckExpand!; expandedDeck = expandedDeck === id ? '' : id; paintModules(); };
  });
  box.querySelectorAll<HTMLButtonElement>('[data-deck-rename]').forEach(b => {
    b.onclick = () => {
      editingDeck = b.dataset.deckRename!;
      paintModules();
      const input = box.querySelector<HTMLInputElement>('[data-deck-rename-input]');
      input?.focus(); input?.select();
    };
  });
  const rename = box.querySelector<HTMLInputElement>('[data-deck-rename-input]');
  if (rename) {
    // 每次 paintModules 都是新元素，所以这个标志天然是每轮编辑独立的。
    let done = false;
    const commit = () => {
      if (done) return;
      done = true;
      const token = fnv1a(rename.dataset.deckRenameInput!);
      const value = rename.value.trim().slice(0, DECK_NAME_MAX);
      value ? deckNames.set(token, value) : deckNames.delete(token);
      saveDeckNames();
      editingDeck = '';
      // 改名后筛选栏的套牌 chip 也要跟着变，所以整体重绘而不是只画模块。
      paintAll();
    };
    rename.onblur = commit;
    rename.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      if (e.key === 'Escape') { e.preventDefault(); done = true; editingDeck = ''; paintModules(); }
    };
  }
  const ig = el<HTMLInputElement>('d-ignore-opponent');
  if (ig) ig.onchange = () => { ignoreOpponent = ig.checked; paintModules(); };
  const ds = el<HTMLSelectElement>('d-sort');
  if (ds) ds.onchange = () => { disagreementSort = ds.value; paintModules(); };
}

function syncHash() {
  const hash = encodeHash(filters, hasLocal());
  if (hash !== location.hash) history.replaceState(null, '', hash || location.pathname + location.search);
}

// 数据集变化：外壳之外全部重建。
function paintAll() {
  computeState();
  paintCount(); paintSources(); paintFilters(); paintModules(); syncHash();
}

// 仅筛选变化：筛选栏 DOM 保持不动，只同步属性并重绘模块。
function paintFiltered() {
  computeState();
  paintCount(); syncFilters(); paintModules(); syncHash();
}

function toggle(key: 'users' | 'decks' | 'opponents', all: string[], value: string) {
  const current = filters[key] ?? all;
  const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value];
  // 取消到一个不剩时回到「全选」：空数组在 URL hash 里不可表示（spec §7.4 规定
  // 显式空值按全选处理），若允许 [] 存在，刷新后会静默变回全选。
  filters = { ...filters, [key]: (next.length === all.length || next.length === 0) ? null : next };
  paintFiltered();
}

// 重新读取部署数据并重算。拖入的本地数据源原样保留，只替换服务端那一个。
async function recompute() {
  const btn = el<HTMLButtonElement>('recompute')!;
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = '读取中…';
  try {
    const records = await loadServerRecords();
    const next: Source = { name: '当前部署', records, local: false };
    const i = sources.findIndex(s => !s.local);
    if (i >= 0) sources[i] = next; else sources.unshift(next);
    notice = `已重新读取部署数据：${records.length} 条`;
  } catch (e) {
    notice = (e as Error).message;
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
  paintAll();
}

// 逐文件读取，坏文件不影响其余文件；每个文件内部坏行由 parseJsonl 逐行跳过（见 data.ts
// 顶部注释）——两层都是「能读多少读多少」，与服务端 import 的整批拒绝语义有意不同。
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
  paintAll();
}

for (const type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, e => {
    e.preventDefault();
    if (type === 'drop') void ingest([...((e as DragEvent).dataTransfer?.files || [])]);
  });
}

window.addEventListener('hashchange', () => {
  // boot() 完成前 sources 为空，此时 decodeHash 会因 available 为空而丢弃
  // u/d/op，随后 syncHash() 的 replaceState 会把残缺 hash 写回地址栏。
  if (!sources.length) return;
  const next = decodeHash(location.hash, availableOf(describeDataset(dataset(), fnv1a)));
  if (JSON.stringify(next) === JSON.stringify(filters)) return;
  filters = next;
  // 地址栏改动可能来自另一份数据集的链接，筛选栏也要跟着重建。
  paintAll();
});

async function boot() {
  root.innerHTML = '<p class="muted">正在读取部署数据…</p>';
  try {
    const records = await loadServerRecords();
    sources = [{ name: '当前部署', records, local: false }];
    filters = decodeHash(location.hash, availableOf(describeDataset(records, fnv1a)));
  } catch (e) {
    root.innerHTML = `<div class="error"><p>${esc((e as Error).message)}</p><button id="retry">重试</button></div>`;
    el('retry')!.onclick = () => void boot();
    return;
  }
  loadDeckNames();
  mount();
  paintAll();
}

void boot();
