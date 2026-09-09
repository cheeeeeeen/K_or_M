import './analytics.css';
import { fnv1a } from './deck.mjs';
import { emptyFilters, applyFilters, describeDataset, availableOf, decodeHash, encodeHash } from './filters.mjs';
import { esc, renderFilterBar, renderOverview, renderFacets, renderTurnOrder, renderCross, renderDisagreements, renderSources } from './render.mjs';
import { loadServerRecords, readSourceFile, combine, type Record_, type Source } from './data';

const root = document.querySelector<HTMLDivElement>('#analytics')!;
let sources: Source[] = [];
let filters = emptyFilters();
let deckLabels = new Map<string, string>();
let ignoreOpponent = false;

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
  // spec §7.5：筛选栏窄屏折叠为可展开区块。render.mjs 必须保持纯函数（无 window），
  // 所以宽窄判定在这里做，只把结果布尔值传给 renderFilterBar。
  const filterBarOpen = window.matchMedia('(min-width: 641px)').matches;
  root.innerHTML = `<header class="ahead"><a href="/">← 返回实验台</a><h1>分析控制台</h1>
    <span class="count">命中 ${shown.length} / ${all.length}</span></header>
    ${renderSources(sources)}
    ${notice ? `<p class="note">${esc(notice)}</p>` : ''}
    ${sources.some(s => s.local) ? '<p class="note warn-banner">当前结果含本地文件数据，分享此链接时对方看到的结果可能不同。</p>' : ''}
    <div id="filter-bar">${renderFilterBar(desc, filters, deckLabelOf, filterBarOpen)}</div>
    <div id="modules">${renderOverview(shown)}${renderFacets(shown, filters.split, filters.sort, deckLabelOf)}${renderTurnOrder(shown)}${renderCross(shown, filters.cross, deckLabelOf)}${renderDisagreements(shown, ignoreOpponent, deckLabelOf)}</div>`;
  bindFilterEvents(desc);
  const hash = encodeHash(filters, sources.some(s => s.local));
  if (hash !== location.hash) history.replaceState(null, '', hash || location.pathname + location.search);
}

function bindFilterEvents(desc: ReturnType<typeof describeDataset>) {
  const toggle = (key: 'users' | 'decks' | 'opponents', all: string[], value: string) => {
    const current = filters[key] ?? all;
    const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value];
    // 取消到一个不剩时回到「全选」：空数组在 URL hash 里不可表示（spec §7.4 规定
    // 显式空值按全选处理），若允许 [] 存在，刷新后会静默变回全选。
    filters = { ...filters, [key]: (next.length === all.length || next.length === 0) ? null : next };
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
  const sel = (id: string, key: 'turn' | 'split' | 'sort' | 'cross') => {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (el) el.onchange = () => { filters = { ...filters, [key]: el.value || null }; render(); };
  };
  sel('f-turn', 'turn'); sel('f-split', 'split'); sel('f-sort', 'sort'); sel('f-cross', 'cross');
  const reset = document.getElementById('f-reset');
  if (reset) reset.onclick = () => { filters = emptyFilters(); render(); };
  const ig = document.getElementById('d-ignore-opponent') as HTMLInputElement | null;
  if (ig) ig.onchange = () => { ignoreOpponent = ig.checked; render(); };
  const fileInput = document.getElementById('source-file') as HTMLInputElement | null;
  const addBtn = document.getElementById('add-source');
  if (addBtn && fileInput) {
    addBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => { void ingest([...(fileInput.files || [])]); fileInput.value = ''; };
  }
  root.querySelectorAll<HTMLButtonElement>('[data-remove-source]').forEach(b => {
    b.onclick = () => { sources.splice(Number(b.dataset.removeSource), 1); render(); };
  });
}

let notice = '';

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
  render();
}

for (const type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, e => {
    e.preventDefault();
    if (type === 'drop') void ingest([...((e as DragEvent).dataTransfer?.files || [])]);
  });
}

window.addEventListener('hashchange', () => {
  // boot() 完成前 sources 为空，此时 decodeHash 会因 available 为空而丢弃
  // u/d/op，随后 render() 的 replaceState 会把残缺 hash 写回地址栏。
  if (!sources.length) return;
  const all = dataset();
  const next = decodeHash(location.hash, availableOf(describeDataset(all, fnv1a)));
  if (JSON.stringify(next) === JSON.stringify(filters)) return;
  filters = next;
  render();
});

async function boot() {
  root.innerHTML = '<p class="muted">正在读取部署数据…</p>';
  try {
    const records = await loadServerRecords();
    sources = [{ name: '当前部署', records, local: false }];
    filters = decodeHash(location.hash, availableOf(describeDataset(records, fnv1a)));
  } catch (e) {
    root.innerHTML = `<div class="error"><p>${esc((e as Error).message)}</p><button id="retry">重试</button></div>`;
    document.getElementById('retry')!.onclick = () => void boot();
    return;
  }
  render();
}

void boot();
