import './style.css';
import opponentSample from '../examples/scg-dallas-metagame.txt?raw';

type OpponentSet = { id: string; entries: [string, number][]; total: number };
type Card = { name: string; translatedName: string; images: string[] };
type Deck = { id: string; cards: [string, number][] };
type Decision = 'snap_keep' | 'keep' | 'neutral' | 'mulligan' | 'snap_mull';
type Scenario = { algorithm: string; onPlay: boolean; handSizeAlgorithm: string; handSize: number };
type Answer = { decision: Decision | ''; slots: number[] };
type SavedAnswer = { decision: Decision; bottoms: string[]; opponent?: { setId: string; type: string } };
type Stats = { total: number; counts: Record<Decision, number> };
type SceneStats = { opponentType: string | null; stats: Stats };

const DECISIONS: { id: Decision; label: string }[] = [
  { id: 'snap_keep', label: '秒接' },
  { id: 'keep', label: '可接' },
  { id: 'neutral', label: '中立' },
  { id: 'mulligan', label: '可调' },
  { id: 'snap_mull', label: '秒调' },
];
const KEEP = new Set<Decision>(['snap_keep', 'keep']);
const sample = `4 Earthbender Ascension
1 Demolition Field
4 Esper Origins
4 Escape Tunnel
4 Icetill Explorer
14 Forest
4 Llanowar Elves
1 Keen-Eyed Curator
4 Mightform Harmonizer
1 Lumbering Worldwagon
2 Meltstrider's Resolve
2 Sapling Nursery
1 Surrak, Elusive Hunter
1 Snakeskin Veil
2 Shared Roots
4 Sazh's Chocobo
3 Ba Sing Se
4 Fabled Passage`;

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const labelOf = (decision: string) => DECISIONS.find(item => item.id === decision)?.label || decision;
const bottomsNeeded = (decision: Decision | '', handSize: number) => decision && KEEP.has(decision) ? 7 - handSize : 0;

let userId = '', userName = '';
let viewedUser = '', historyOffset = 0, myDeckId = '';
let deck: Deck | null = null, hand: string[] = [], metadata: Record<string, Card> = {}, seed = 'default', index = '1';
let mode = localStorage.getItem('km-mode') || 'image', busy = false, saved = false;
let scenario: Scenario | null = null;
let opponents: OpponentSet | null = null;
let answers: Record<string, Answer> = {};
let lastSlots: number[] = [];
let stats: SceneStats[] | null = null;

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `<header><a class="brand" href="/">K<span>/</span>M <small>OPENING HAND LAB</small></a><span class="local"><i></i> 测试数据集</span></header>
<main><section class="panel identity-panel"><div><h2>测试者身份</h2><p class="muted small">输入自定义用户 ID 后开始记录。同一 ID 跨设备共用数据，区分大小写；无需密码。</p></div><form id="identity-form"><label for="user-name">用户 ID</label><input id="user-name" maxlength="40" placeholder="例如 张三 或 tester-01" autocomplete="username"><button class="primary" type="submit">使用此 ID</button></form><span class="tag" id="current-user">尚未设置用户 ID</span></section><section class="heading"><div><p class="eyebrow">万智牌 · 起手决策实验室</p><h1>这一手，<em>怎么判断？</em></h1><p class="muted">始终展示七张牌。按起手数量、先后手和对手，分别给出秒接、可接、中立、可调或秒调。</p></div><span class="edition">DEMO / 02</span></section>
<div class="layout"><aside><section class="panel"><div class="section-title"><h2>你的套牌</h2><span class="tag" id="deck-count">未导入</span></div><p class="muted small">每行「数量 牌名」，至少 60 张。</p><textarea id="deck-text" aria-label="套牌文本" spellcheck="false" placeholder="4 Llanowar Elves&#10;56 Forest"></textarea><div class="row"><button id="sample" class="quiet">填入示例</button><button id="load" class="primary">导入套牌 ↗</button></div><details><summary>使用套牌标识</summary><textarea id="deck-code" aria-label="套牌标识" placeholder="km1.…"></textarea><div class="row"><button id="decode">载入标识</button><button id="copy-deck">复制当前标识</button></div></details><div id="deck-list"></div></section>
<section class="panel opponents-panel"><div class="section-title"><h2>对手集合</h2><span class="tag" id="opponent-count">未启用</span></div><p class="muted small">每行「套牌类型 占比」，例如 Izzet Prowess 10.20%。也支持小数 0.1020。忽略 Other/Others 后自动归一化。启用后需对各个对手分别作答。</p><textarea id="opponents-text" aria-label="对手集合文本" placeholder="Izzet Prowess 10.20%&#10;Esper Blink 7.10%&#10;Other 82.70%" spellcheck="false"></textarea><div class="row"><button id="opponents-sample" class="quiet">填入截图示例</button><button id="opponents-apply" class="primary">应用集合</button></div><details><summary>使用对手集合标识</summary><textarea id="opponents-code" aria-label="对手集合标识" placeholder="kmo1.…"></textarea><div class="row"><button id="opponents-decode">载入标识</button><button id="opponents-copy">复制标识</button></div></details><div id="opponents-list"></div><button id="opponents-clear" class="quiet">不指定对手集合</button></section>
<section class="panel data-panel"><p class="eyebrow">YOUR LOCAL COLLECTION</p><h2>让每次决定都有迹可循</h2><p class="muted small">决定保存在部署服务器的 SQLite 中，按用户 ID 归档。可导出全部数据，或在用户记录中按用户导出。</p><div class="row"><a class="button" href="/api/export" download>导出 JSONL ↓</a><button id="import-file">导入数据 ↑</button></div><input type="file" id="file" accept=".jsonl,.ndjson,.json" hidden><p class="muted small">测试期间未设鉴权。请使用各自约定的 ID。跨机器对齐请交换 JSONL。</p></section></aside>
<section class="workspace"><div class="panel trainer"><div class="section-title"><div><p class="eyebrow">THE OPENING SEVEN</p><h2>起手实验台</h2></div><div class="segmented"><button id="image-mode">图片</button><button id="text-mode">文字</button></div></div><form id="jump" class="controls"><label>会话种子<input id="seed" value="default" maxlength="200"></label><label class="index-field">起手编号<input id="index" value="1" inputmode="numeric" pattern="[1-9][0-9]{0,29}"></label><button type="submit">重现起手 ↗</button></form><div id="turn-order" class="turn-order" aria-live="polite" hidden></div><div id="hand-size" class="hand-size" aria-live="polite" hidden></div><div id="hand"></div><div id="decision"></div></div><section class="panel" id="stats"></section><section class="panel my-stats-panel"><div class="section-title"><div><p class="eyebrow">MY DECK DECISIONS</p><h2>我的套牌统计</h2></div><button id="refresh-my-stats">刷新统计</button></div><label class="muted small" for="my-deck">选择我记录过的套牌</label><select id="my-deck"><option value="">尚未选择套牌</option></select><div id="my-deck-summary"><p class="muted">请先设置用户 ID。</p></div></section><section class="panel history-panel"><div class="section-title"><h2>用户记录</h2><button id="refresh-users">刷新用户列表</button></div><div class="row"><select id="history-user" aria-label="查看用户记录"><option value="">请选择用户</option></select><a id="export-user" class="button" hidden>导出此用户 ↓</a></div><div id="history"><p class="muted small">可按用户查看记录，或导出其完整 JSONL 数据。</p></div><div class="row"><button id="history-prev" hidden>上一页</button><button id="history-next" hidden>下一页</button></div></section><p class="footnote">相同套牌 + 种子 + 编号 = 相同七张牌、先后手与起手数量<br>卡牌资料与图片来自 <a href="https://mtgch.com" target="_blank" rel="noreferrer">MTGCH</a>，卡牌版权归 Wizards of the Coast 所有。</p></section></div></main><div id="notice" role="status" aria-live="polite" hidden></div>`;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function notice(message: string, error = false) { el('notice').textContent = message; el('notice').className = error ? 'error' : ''; el('notice').hidden = false; }
async function api(path: string, data: unknown) { const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); const result = await r.json(); if (!r.ok) throw Error(result.error || '请求失败'); return result; }
async function getApi(path: string) { const r = await fetch('/api/' + path); const result = await r.json(); if (!r.ok) throw Error(result.error || '请求失败'); return result; }
async function task(action: () => Promise<void>) { if (busy) return; busy = true; el('notice').hidden = true; document.body.classList.add('busy'); document.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.disabled = true); try { await action(); } catch (e) { notice((e as Error).message, true); } finally { busy = false; document.body.classList.remove('busy'); document.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.disabled = false); render(); } }

function answerKeys() { return opponents ? opponents.entries.map(([name]) => name) : ['']; }
function emptyAnswers() { return Object.fromEntries(answerKeys().map(key => [key, { decision: '' as const, slots: [] as number[] }])); }
function slotsFromBottoms(bottoms: string[]) {
  const used = new Set<number>(), slots: number[] = [];
  for (const name of bottoms) {
    const i = hand.findIndex((card, index) => card === name && !used.has(index));
    if (i >= 0) { used.add(i); slots.push(i); }
  }
  return slots.sort((a, b) => a - b);
}
function namesFromSlots(slots: number[]) { return slots.map(i => hand[i]).sort(); }
function completeAnswer(answer: Answer) {
  if (!answer.decision || !scenario) return false;
  return answer.slots.length === bottomsNeeded(answer.decision, scenario.handSize);
}
function applySavedAnswers(savedAnswers: SavedAnswer[]) {
  answers = emptyAnswers();
  for (const record of savedAnswers) {
    const key = record.opponent?.type ?? '';
    if (answers[key]) answers[key] = { decision: record.decision, slots: slotsFromBottoms(record.bottoms || []) };
  }
}

function renderDecisionButtons(key: string, current: Decision | '') {
  return `<div class="choice-row">${DECISIONS.map(item => `<button type="button" data-choice="${esc(key)}" data-decision="${item.id}" class="${current === item.id ? 'active ' : ''}${KEEP.has(item.id) ? 'keepish' : item.id === 'neutral' ? 'neutral' : 'mulligan'}">${item.label}</button>`).join('')}</div>`;
}
function renderBottoms(key: string, answer: Answer) {
  const need = scenario ? bottomsNeeded(answer.decision, scenario.handSize) : 0;
  if (!need) return '';
  return `<div class="bottom-picker"><p>请选择放回的 ${need} 张牌 <small>已选 ${answer.slots.length}/${need}</small></p><div class="bottom-cards">${hand.map((name, i) => `<button type="button" class="bottom-card${answer.slots.includes(i) ? ' picked' : ''}" data-bottom="${esc(key)}" data-slot="${i}">${esc(name)}</button>`).join('')}</div></div>`;
}
function renderStatsBlock(title: string, s: Stats) {
  const pct = (n: number, d: number) => d ? (n / d * 100).toFixed(1) + '%' : '—';
  return `<div class="stats-block"><div class="section-title"><h3>${esc(title)}</h3><span class="tag">${s.total} 位参与者</span></div>${!s.total ? '<p class="muted">还没有其他人评价这个场景。</p>' : DECISIONS.map(item => `<div class="rating-row"><span>${item.label}</span><progress max="${s.total}" value="${s.counts[item.id] || 0}"></progress><span>${pct(s.counts[item.id] || 0, s.total)} <small>(${s.counts[item.id] || 0})</small></span></div>`).join('')}</div>`;
}

function render() {
  el('current-user').textContent = userName ? '当前用户：' + userName : '尚未设置用户 ID';
  el('opponent-count').textContent = opponents ? opponents.entries.length + ' 种类型' : '未启用';
  el('opponents-list').innerHTML = opponents ? `<details open><summary>当前集合 · 归一化占比</summary>${opponents.entries.map(([name, w]) => `<div class="deck-row"><span>${esc(name)}</span><b>${(w / opponents!.total * 100).toFixed(2)}%</b></div>`).join('')}<p class="muted small">显示值四舍五入到 0.01%。作答时按类型分别选择，不再随机抽取单个对手。</p></details>` : '';
  el('turn-order').hidden = !hand.length || !scenario;
  el('turn-order').textContent = scenario ? (scenario.onPlay ? '先手 · 你先行动' : '后手 · 对手先行动') : '';
  el('turn-order').dataset.order = scenario?.onPlay ? 'play' : 'draw';
  el('hand-size').hidden = !hand.length || !scenario;
  el('hand-size').textContent = scenario ? `起手数量 ${scenario.handSize} 张 · 始终展示七张${scenario.handSize < 7 ? ` · 可接或秒接时需放回 ${7 - scenario.handSize} 张` : ''}` : '';
  el('image-mode').classList.toggle('active', mode === 'image');
  el('text-mode').classList.toggle('active', mode === 'text');
  el('hand').className = hand.length ? 'cards ' + mode : 'empty';
  el('hand').innerHTML = hand.length ? hand.map((name, i) => { const c = metadata[name]; return `<article class="card"><div class="card-art">${mode === 'image' && c?.images?.[0] ? `<img src="${esc(c.images[0])}" alt="${esc(name)}" data-slot="${i}">` : ''}<span class="fallback">${esc(name)}</span></div><div class="card-label"><span class="card-number">0${i + 1}</span><div><strong>${esc(name)}</strong>${mode === 'image' ? `<small>${esc(c?.translatedName || '')}</small>` : ''}</div></div>${mode === 'image' && c?.images.length > 1 ? `<button class="flip quiet" data-flip="${i}">翻面 ↻</button>` : ''}</article>`; }).join('') : `<div class="empty-cards"><span>K</span><span>/</span><span>M</span></div><h3>从一副套牌开始</h3><p>在左侧粘贴套牌，或填入示例。<br>每一手都可以通过种子与编号再次找到。</p>`;
  el('hand').querySelectorAll<HTMLImageElement>('img').forEach(img => { img.onerror = () => { img.hidden = true; }; });
  el('hand').querySelectorAll<HTMLButtonElement>('[data-flip]').forEach(b => b.onclick = () => { const i = Number(b.dataset.flip), img = el('hand').querySelector<HTMLImageElement>(`img[data-slot="${i}"]`)!; const images = metadata[hand[i]].images; img.hidden = false; img.src = images[(images.indexOf(img.src) + 1) % images.length]; });

  if (!hand.length) el('decision').innerHTML = '';
  else if (!userName) el('decision').innerHTML = `<p class="muted">请先在页面顶部设置用户 ID，再记录这手牌的决定。</p><div class="row decision-actions"><button id="next" class="primary">下一手 →</button></div>`;
  else {
    const keys = answerKeys();
    el('decision').innerHTML = `<div class="decision-board">
      <div class="decision-toolbar">
        <div><strong>为每个对局选择判断</strong><small>${opponents ? '可以只回答部分对手。未完成的可接/秒接不会提交。' : '未指定对手集合时，这条决定适用于所有对局。'}</small></div>
        <div class="choice-row">${DECISIONS.map(item => `<button type="button" data-apply-all="${item.id}">全部${item.label}</button>`).join('')}</div>
        ${scenario && scenario.handSize < 7 ? '<button type="button" id="apply-bottoms">将放回的牌应用到所有对手</button>' : ''}
      </div>
      ${keys.map(key => { const answer = answers[key] || { decision: '', slots: [] }; return `<section class="matchup"><div class="section-title"><h3>${key ? esc(key) : '所有对局'}</h3>${completeAnswer(answer) ? '<span class="tag">可提交</span>' : answer.decision ? '<span class="tag">未完成</span>' : ''}</div>${renderDecisionButtons(key, answer.decision)}${renderBottoms(key, answer)}</section>`; }).join('')}
      <div class="row decision-actions"><button id="submit" class="primary">提交已完成的决定</button><button id="next">下一手 →</button></div>
      ${saved ? '<p class="muted small">已保存的决定会与再次提交取并集；同一对手以新回答为准。</p>' : ''}
    </div>`;
    el('decision').querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(button => button.onclick = () => {
      const key = button.dataset.choice!, decision = button.dataset.decision as Decision;
      const current = answers[key] || { decision: '', slots: [] };
      answers[key] = { decision, slots: KEEP.has(decision) ? current.slots.slice(0, bottomsNeeded(decision, scenario!.handSize)) : [] };
      render();
    });
    el('decision').querySelectorAll<HTMLButtonElement>('[data-apply-all]').forEach(button => button.onclick = () => {
      const decision = button.dataset.applyAll as Decision;
      for (const key of keys) {
        const current = answers[key] || { decision: '', slots: [] };
        answers[key] = { decision, slots: KEEP.has(decision) ? current.slots.slice(0, bottomsNeeded(decision, scenario!.handSize)) : [] };
      }
      render();
    });
    el('decision').querySelectorAll<HTMLButtonElement>('[data-bottom]').forEach(button => button.onclick = () => {
      const key = button.dataset.bottom!, slot = Number(button.dataset.slot), answer = answers[key];
      if (!answer?.decision || !scenario) return;
      const need = bottomsNeeded(answer.decision, scenario.handSize);
      if (!need) return;
      const slots = answer.slots.includes(slot) ? answer.slots.filter(i => i !== slot) : answer.slots.length < need ? [...answer.slots, slot] : [...answer.slots.slice(1), slot];
      answers[key] = { ...answer, slots };
      lastSlots = slots;
      render();
    });
    if (el('apply-bottoms')) el('apply-bottoms').onclick = () => {
      if (!scenario) return;
      const need = 7 - scenario.handSize;
      if (lastSlots.length !== need) { notice(`请先为其中一个可接/秒接对局选满 ${need} 张放回牌`, true); return; }
      let applied = 0;
      for (const key of keys) {
        const answer = answers[key];
        if (answer?.decision && KEEP.has(answer.decision)) { answers[key] = { ...answer, slots: [...lastSlots] }; applied++; }
      }
      if (!applied) { notice('当前没有已选择可接或秒接的对手', true); return; }
      render();
    };
    if (el('submit')) el('submit').onclick = () => submitAnswers();
  }
  if (el('next')) el('next').onclick = () => task(() => loadHand(seed, (BigInt(index) + 1n).toString()));
  el('stats').innerHTML = !stats ? `<p class="eyebrow">COMMUNITY PERSPECTIVE</p><h2>先做决定，再看答案</h2><p class="muted">提交后，这里将展示其他参与者在相同七张牌、先后手、起手数量和对手下的五档分布。</p>` : `<div class="section-title"><div><p class="eyebrow">COMMUNITY PERSPECTIVE</p><h2>其他牌手怎么选？</h2></div></div>${stats.map(item => renderStatsBlock(item.opponentType || '所有对局', item.stats)).join('')}<p class="muted small">仅统计相同先后手、起手数量、对手集合与对手类型的决定，排除当前参与者。</p>`;
  if (deck) { el('deck-count').textContent = deck.cards.reduce((n, c) => n + c[1], 0) + ' 张'; el('deck-list').innerHTML = `<details><summary>${deck.cards.length} 种卡牌 · 查看已导入列表</summary>${deck.cards.map(([n, c]) => `<div class="deck-row"><span>${esc(n)}</span><b>${c}</b></div>`).join('')}</details>`; }
}

async function loadHand(nextSeed: string, nextIndex: string, nextOpponents: OpponentSet | null = opponents) {
  notice('正在生成起手并读取卡牌…');
  const result = await api('hand', { deckId: deck!.id, seed: nextSeed, index: nextIndex, opponentSetId: nextOpponents?.id ?? null, userName: userName || undefined });
  seed = nextSeed; index = nextIndex; hand = result.hand; scenario = result.scenario; opponents = nextOpponents; metadata = result.metadata;
  applySavedAnswers(result.answers || []);
  saved = (result.answers || []).length > 0; stats = null; lastSlots = [];
  el<HTMLInputElement>('seed').value = seed; el<HTMLInputElement>('index').value = index;
  localStorage.setItem('km-session', JSON.stringify({ deck, seed, index, opponentSetId: opponents?.id ?? null }));
  el('notice').hidden = true;
  if (result.warnings.length) notice('部分卡图不可用，已保留文字展示：' + result.warnings.join('；'), true);
}
async function loadDeck(input: unknown) { notice('正在向 MTGCH 校验牌名，首次导入可能需要一些时间…'); const result = await api('decks', input); deck = result; hand = []; stats = null; saved = false; await loadHand('default', '1'); }
function submitAnswers() {
  void task(async () => {
    const payload = answerKeys().flatMap(key => {
      const answer = answers[key];
      if (!answer || !completeAnswer(answer)) return [];
      return [{ opponentType: key || null, decision: answer.decision, bottoms: namesFromSlots(answer.slots) }];
    });
    if (!payload.length) throw Error('请至少完成一条决定后再提交。未选择任何选项时，可以直接进入下一手。');
    const incomplete = answerKeys().filter(key => answers[key]?.decision && !completeAnswer(answers[key])).length;
    const result = await api('decisions', { deckId: deck!.id, seed, index, userId, userName, opponentSetId: opponents?.id ?? null, answers: payload });
    stats = result.stats; saved = true; myDeckId = deck!.id;
    applySavedAnswers(await api('hand', { deckId: deck!.id, seed, index, opponentSetId: opponents?.id ?? null, userName }).then(r => r.answers));
    if (incomplete) notice(`已保存 ${payload.length} 条决定；另有 ${incomplete} 条可接/秒接尚未选完放回牌，未提交。`);
    try { await refreshMyDecks(); } catch { notice('决定已保存，但个人统计刷新失败，请点击刷新统计重试。', true); }
  });
}
async function copyCode(text: string, id: string) {
  if (navigator.clipboard) { try { await navigator.clipboard.writeText(text); return; } catch {} }
  const field = el<HTMLTextAreaElement>(id); field.value = text; const details = field.closest('details'); if (details) details.open = true; field.focus(); field.select();
  if (!document.execCommand('copy')) throw Error('已选中标识，请按 Ctrl+C 或长按复制');
}
function renderOwnStats(s: Stats) {
  const pct = (n: number, total: number) => total ? (n / total * 100).toFixed(1) + '%' : '—';
  return DECISIONS.map(item => `<div class="rating-row"><span>${item.label}</span><progress max="${s.total || 1}" value="${s.counts[item.id] || 0}"></progress><span>${pct(s.counts[item.id] || 0, s.total)} <small>(${s.counts[item.id] || 0})</small></span></div>`).join('');
}
async function refreshMyDecks() {
  if (!userName) { el('my-deck-summary').textContent = '请先设置用户 ID。'; el('my-deck').innerHTML = '<option value="">尚未选择套牌</option>'; return; }
  const decks: { deckId: string; shortId: string; totalCards: number; summary: string; recordCount: number }[] = await api('my-decks', { userName });
  if (!decks.some(d => d.deckId === myDeckId)) myDeckId = decks[0]?.deckId || '';
  el('my-deck').innerHTML = '<option value="">请选择我的套牌</option>' + decks.map(d => `<option value="${esc(d.deckId)}">${esc(d.shortId)} · ${d.totalCards} 张 · ${d.recordCount} 条 · ${esc(d.summary)}</option>`).join('');
  el<HTMLSelectElement>('my-deck').value = myDeckId;
  if (myDeckId) await loadMyDeckStats();
  else el('my-deck-summary').innerHTML = '<p class="muted">这个用户还没有套牌决定。提交第一条记录后，套牌会自动出现在这里。</p>';
}
async function loadMyDeckStats() {
  if (!myDeckId) { el('my-deck-summary').textContent = '请选择要查看的套牌。'; return; }
  const s: Stats & { cards: [string, number][] } = await api('my-deck-stats', { userName, deckId: myDeckId });
  el('my-deck-summary').innerHTML = `<p class="muted small">用户：${esc(userName)} · <b data-own-total>${s.total}</b> 条决定 · 汇总此套牌的全部起手与场景</p>
 <div class="own-choice-stats">${renderOwnStats(s)}</div>
 <p class="muted small">每条决定对应一个对手或“所有对局”。同一手牌与场景下，同一对手只保留最新决定。</p>
 <details><summary>查看选中套牌（${s.cards.reduce((n, c) => n + c[1], 0)} 张）</summary>${s.cards.map(([name, n]) => `<div class="deck-row"><span>${esc(name)}</span><b>${n}</b></div>`).join('')}<code>${esc(myDeckId)}</code></details>`;
}
el('my-deck').onchange = () => task(async () => { myDeckId = el<HTMLSelectElement>('my-deck').value; await loadMyDeckStats(); });
el('refresh-my-stats').onclick = () => task(() => refreshMyDecks());
async function refreshPeople() {
  const users: { userId: string; userName: string | null; count: number }[] = await getApi('users');
  el('history-user').innerHTML = '<option value="">请选择用户</option>' + users.map(u => `<option value="${esc(u.userId)}">${esc(u.userName || '旧匿名 ' + u.userId)}（${u.count} 条）</option>`).join('');
  el<HTMLSelectElement>('history-user').value = viewedUser;
  if (viewedUser) await loadHistory();
}
async function loadHistory() {
  if (!viewedUser) { el('history').textContent = '请选择用户'; el('export-user').hidden = true; el('history-prev').hidden = true; el('history-next').hidden = true; return; }
  const data = await getApi('history?' + new URLSearchParams({ userId: viewedUser, offset: String(historyOffset) }));
  el<HTMLAnchorElement>('export-user').href = '/api/export?userId=' + encodeURIComponent(viewedUser); el('export-user').hidden = false;
  el('history').innerHTML = `<p class="muted small">共 ${data.total} 条决定 · 每页 50 条 · 同一手牌与场景下同一对手保留最新决定</p>` + data.records.map((r: { index: string; seed: string; decision: string; bottoms: string[]; updatedAt: string; hand: string[]; scenario: Scenario; opponent?: { type: string }; deckId: string }) => `<details class="history-record"><summary>第 ${esc(r.index)} 手 · ${esc(labelOf(r.decision))} · ${r.scenario.onPlay ? '先手' : '后手'} · 起手 ${r.scenario.handSize} 张</summary><p>种子：${esc(r.seed)} · 对手：${esc(r.opponent?.type || '所有对局')}</p><p>${r.hand.map(esc).join(' / ')}</p>${r.bottoms?.length ? `<p>放回：${r.bottoms.map(esc).join(' / ')}</p>` : ''}<small>${esc(r.updatedAt)}</small><details><summary>套牌标识</summary><code>${esc(r.deckId)}</code></details></details>`).join('');
  el('history-prev').hidden = historyOffset === 0; el('history-next').hidden = historyOffset + 50 >= data.total;
}
el('identity-form').onsubmit = e => {
  e.preventDefault();
  void task(async () => {
    const identity = await api('users', { userName: el<HTMLInputElement>('user-name').value });
    userId = identity.userId; userName = identity.userName; localStorage.setItem('km-user-name', userName);
    el<HTMLInputElement>('user-name').value = userName; saved = false; stats = null; viewedUser = userId; historyOffset = 0;
    myDeckId = ''; await refreshMyDecks(); await refreshPeople();
    if (deck) await loadHand(seed, index);
    notice('已切换到用户 ' + userName + '；后续决定将记录在此 ID 下。');
  });
};
el('refresh-users').onclick = () => task(() => refreshPeople());
el('history-user').onchange = () => task(async () => { viewedUser = el<HTMLSelectElement>('history-user').value; historyOffset = 0; await loadHistory(); });
el('history-prev').onclick = () => task(async () => { historyOffset = Math.max(0, historyOffset - 50); await loadHistory(); });
el('history-next').onclick = () => task(async () => { historyOffset += 50; await loadHistory(); });
async function setOpponents(next: OpponentSet | null) {
  if (deck) await loadHand(seed, index, next);
  else { opponents = next; answers = emptyAnswers(); }
  localStorage.setItem('km-opponents', JSON.stringify(next?.id ?? null));
}
el('opponents-sample').onclick = () => { el<HTMLTextAreaElement>('opponents-text').value = opponentSample; };
el('opponents-apply').onclick = () => task(async () => { const text = el<HTMLTextAreaElement>('opponents-text').value.trim(); await setOpponents(text ? await api('opponents', { text }) : null); });
el('opponents-decode').onclick = () => task(async () => { await setOpponents(await api('opponents', { id: el<HTMLTextAreaElement>('opponents-code').value.trim() })); });
el('opponents-copy').onclick = () => task(async () => { if (!opponents) throw Error('请先应用对手集合'); el<HTMLTextAreaElement>('opponents-code').value = opponents.id; await copyCode(opponents.id, 'opponents-code'); notice('已复制对手集合标识；复现时同时提供套牌标识、种子和编号。'); });
el('opponents-clear').onclick = () => task(() => setOpponents(null));
el('sample').onclick = () => { el<HTMLTextAreaElement>('deck-text').value = sample; };
el('load').onclick = () => task(() => loadDeck({ text: el<HTMLTextAreaElement>('deck-text').value }));
el('decode').onclick = () => task(() => loadDeck({ id: el<HTMLTextAreaElement>('deck-code').value.trim() }));
el('copy-deck').onclick = () => task(async () => { if (!deck) throw Error('请先导入套牌'); el<HTMLTextAreaElement>('deck-code').value = deck.id; await copyCode(deck.id, 'deck-code'); notice('已复制可逆套牌标识。分享时请同时提供会话种子和起手编号。'); });
el('jump').onsubmit = e => { e.preventDefault(); if (!deck) { notice('请先导入套牌', true); return; } void task(() => loadHand(el<HTMLInputElement>('seed').value, el<HTMLInputElement>('index').value)); };
el('image-mode').onclick = () => { mode = 'image'; localStorage.setItem('km-mode', mode); render(); };
el('text-mode').onclick = () => { mode = 'text'; localStorage.setItem('km-mode', mode); render(); };
el('import-file').onclick = () => el('file').click();
el<HTMLInputElement>('file').onchange = e => { const input = e.target as HTMLInputElement, file = input.files?.[0]; if (file) void task(async () => { if (file.size > 20 * 1024 * 1024) throw Error('文件不能超过 20 MB'); const r = await api('import', { text: await file.text() }); notice(`新增 ${r.added} 条，跳过 ${r.skipped} 条重复记录，${r.conflicts.length} 条冲突（保留本地记录）。${r.conflicts.length ? '冲突 ID：' + r.conflicts.join(', ') : ''}`); input.value = ''; await refreshMyDecks(); if (deck) await loadHand(seed, index); }); };
render();
const session = localStorage.getItem('km-session');
void task(async () => {
  try {
    const savedName = localStorage.getItem('km-user-name');
    if (savedName) { const identity = await api('users', { userName: savedName }); userId = identity.userId; userName = identity.userName; el<HTMLInputElement>('user-name').value = userName; viewedUser = userId; }
    await refreshPeople(); await refreshMyDecks();
    const s = session ? JSON.parse(session) : null;
    const setId = s?.opponentSetId ?? JSON.parse(localStorage.getItem('km-opponents') || 'null');
    if (setId) opponents = await api('opponents', { id: setId });
    if (s) { deck = s.deck; await loadHand(s.seed, s.index); }
  } catch (e) { deck = null; hand = []; opponents = null; localStorage.removeItem('km-session'); localStorage.removeItem('km-opponents'); throw e; }
});
