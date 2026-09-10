import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fnv1a } from '../src/deck.mjs';
import { emptyFilters, describeDataset } from '../src/filters.mjs';
import { esc, renderFilterBar, renderOverview, pct, renderFacets, intervalBar, renderTurnOrder, renderCross, renderDisagreements, renderSources, userLabel, renderDeckList, renderDeckDetail, filterSummaryText, DECK_ROWS_VISIBLE, DECK_NAME_MAX } from '../src/render.mjs';
import { encodeDeck } from '../server/core.mjs';
// 这里 import 的是 .ts 源文件，依赖 Node ≥22.18.0 默认开启的类型剥离
// （type stripping）——这正是 spec §4.2 提到、原本要避开的方案之一
// （"--experimental-strip-types" 实验特性）。之所以在这里可以接受：类型剥离自
// Node 22.18.0 起默认开启（无需实验性 flag），而 22.18.0 正是 package.json
// engines.node 的下限，所以在声明的最低 Node 版本上就能直接跑通。若将来要把
// engines.node 的下限降到 22.18.0 以下，就需要把 parseJsonl 移到 .mjs。
import { parseJsonl } from '../src/data.ts';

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
  // 能解码的套牌显示总张数。这里显式构造而不用 fixture——fixture 的 deckId 是
  // 匿名化占位符（km1.DECK1），payload 长度使 base64 非法，按设计不可解码。
  const real = encodeDeck([['Forest', 24], ['Island', 36]]);
  const decodable = { users: [], opponents: [], decks: [{ token: fnv1a(real), deckId: real, count: 7 }] };
  const good = renderFilterBar(decodable, emptyFilters(), () => '套牌 A');
  assert.match(good, /60 张/);
  assert.match(good, /7 条/);
  assert.match(good, /套牌 A/);
  // 解码失败时降级为「无法解析」，不抛出、不影响其余 chip 内容
  const broken = { users: [], opponents: [], decks: [{ token: 'deadbeef', deckId: 'km1.@@@坏标识', count: 3 }] };
  const html = renderFilterBar(broken, emptyFilters(), () => '套牌 X');
  assert.match(html, /无法解析/);
  assert.match(html, /3 条/);
  // fixture 的匿名化 deckId 同样走降级路径，整页不受影响
  assert.match(renderFilterBar(DESC, emptyFilters(), DECK_LABEL_OF), /无法解析/);
});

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
  // deckId 只能作为点击句柄留在 data 属性里，不得成为行标签的可见文字。
  // （展开后的详情会把完整 deckId 作为可复制文本显示，那是刻意的，见 renderDeckDetail。）
  assert.doesNotMatch(html.replace(/<[^>]+>/g, ' '), /km1\.DECK/, 'deckId 不得作为可见文字出现');
  assert.match(html, /data-deck-expand="km1\.DECK1"/, 'deckId 作为展开句柄放在 data 属性里');
});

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
  assert.match(html, /2\.9[56]/, '16 组比较的 Bonferroni 阈值应出现在横幅里');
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
  assert.doesNotMatch(byDeck.replace(/<[^>]+>/g, ' '), /km1\.DECK/, 'deckId 不得作为可见文字出现');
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

test('renderDisagreements 列出重叠手牌并报出两个分歧率', () => {
  const html = renderDisagreements(FULL, false, DECK_LABEL_OF);
  assert.equal((html.match(/data-scene=/g) || []).length, 36);
  assert.match(html, /36<\/b><small>手有重叠/);
  assert.match(html, /22%<\/b><small>决策分歧 · 8 \/ 36/);
  assert.match(html, /35%<\/b><small>评分分歧 · 6 \/ 17/);
  assert.match(html, /<b>分母不同<\/b>/, '必须写明两个率的分母不同');
  assert.match(html, /忽略对手集合差异/);
});

test('renderDisagreements 默认排序让两类分歧都浮到顶部', () => {
  const html = renderDisagreements(FULL, false, DECK_LABEL_OF);
  const rows = [...html.matchAll(/data-dissent="([\d.]+)" data-spread="(\d*)"/g)]
    .map(m => ({ dissent: Number(m[1]), spread: m[2] === '' ? null : Number(m[2]) }));
  assert.equal(rows.length, 36);
  const interesting = rows.filter(r => r.dissent > 0 || (r.spread ?? 0) >= 2).length;
  assert.ok(interesting > 0);
  assert.ok(rows.slice(0, interesting).every(r => r.dissent > 0 || (r.spread ?? 0) >= 2),
    '只按 dissent 排会把评分分歧埋到底部——默认排序必须两类都提上来');
  // 按评分极差排序时首行必须是极差最大的
  const bySpread = [...renderDisagreements(FULL, false, DECK_LABEL_OF, 'spread')
    .matchAll(/data-spread="(\d*)"/g)].map(m => m[1]);
  assert.equal(bySpread[0], '3');
});

test('renderDisagreements 的评分列与排序下拉', () => {
  const html = renderDisagreements(FULL, false, DECK_LABEL_OF);
  assert.match(html, /id="d-sort"/);
  assert.match(html, /任一种分歧/);
  assert.match(html, /★/, '应显示星级区间');
  assert.match(html, /spread-hi/, '极差达阈值的行应被标记');
  assert.match(html, /—/, '不可算评分极差的行显示破折号');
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

test('renderDisagreements 忽略对手模式下场景摘要如实反映组内对手构成，而非只取样本记录', () => {
  const base = FULL.find(r => r.opponent);
  // sample（组内第一条）没有对手，但组内另一条有明确对手——旧实现取
  // r.sample.opponent 会显示成「未指定对手」，掩盖组内其实存在对手的事实。
  const noOpp = { ...base, id: 'z1', userId: 'u1', userName: 'U1', decision: 'K', opponent: null };
  const withOpp = { ...base, id: 'z2', userId: 'u2', userName: 'U2', decision: 'M', rating: null,
    opponent: { ...base.opponent, type: 'Burn' } };
  const mixed = renderDisagreements([noOpp, withOpp], true, DECK_LABEL_OF);
  assert.match(mixed, /未指定对手/);
  assert.match(mixed, /Burn/);

  // 2~3 种不同对手时全部列出（去重后）
  const three = ['Burn', 'Control', 'Aggro'].map((type, i) => ({
    ...base, id: 'w' + i, userId: 'u' + i, userName: 'U' + i, decision: i % 2 ? 'K' : 'M', rating: null,
    opponent: { ...base.opponent, type },
  }));
  const html3 = renderDisagreements(three, true, DECK_LABEL_OF);
  assert.match(html3, /Burn \/ Control \/ Aggro/);

  // 超过 3 种时折叠为计数，而不是把摘要撑爆
  const many = ['Burn', 'Control', 'Aggro', 'Combo', 'Midrange'].map((type, i) => ({
    ...base, id: 'v' + i, userId: 'v' + i, userName: 'V' + i, decision: i % 2 ? 'K' : 'M', rating: null,
    opponent: { ...base.opponent, type },
  }));
  const htmlMany = renderDisagreements(many, true, DECK_LABEL_OF);
  assert.match(htmlMany, /5 种对手/);

  // 只有一种对手时（含全都没有对手集合的情形）文案与非忽略模式一致
  const bothNone = [
    { ...base, id: 's1', userId: 'u1', userName: 'U1', decision: 'K', opponent: null },
    { ...base, id: 's2', userId: 'u2', userName: 'U2', decision: 'M', rating: null, opponent: null },
  ];
  const same = renderDisagreements(bothNone, true, DECK_LABEL_OF);
  assert.match(same, /未指定对手/);
});

test('renderDisagreements 转义矩阵单元格里的评分，防止注入', () => {
  const base = FULL.find(r => r.opponent);
  const a = { ...base, id: 'r1', userId: 'u1', userName: 'U1', decision: 'K', rating: '<img src=x>' };
  const b = { ...base, id: 'r2', userId: 'u2', userName: 'U2', decision: 'M', rating: null };
  const html = renderDisagreements([a, b], false, DECK_LABEL_OF);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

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

test('parseJsonl 拒绝非法评分但保留其余合法行——拖入文件不经服务端 validate()，rating 是唯一直接渲染的数值字段', () => {
  const text = [
    JSON.stringify({ id: 'a', deckId: 'd', decision: 'K', rating: 3 }),
    JSON.stringify({ id: 'b', deckId: 'd', decision: 'K', rating: 0 }),
    JSON.stringify({ id: 'c', deckId: 'd', decision: 'K', rating: 6 }),
    JSON.stringify({ id: 'd', deckId: 'd', decision: 'K', rating: 2.5 }),
    JSON.stringify({ id: 'e', deckId: 'd', decision: 'K', rating: '3' }),
    JSON.stringify({ id: 'f', deckId: 'd', decision: 'M', rating: null }),
    JSON.stringify({ id: 'g', deckId: 'd', decision: 'M' }),
  ].join('\n');
  const { records, skipped } = parseJsonl(text);
  assert.deepEqual(records.map(r => r.id), ['a', 'f', 'g'], '只有评分为 null/undefined 或 1-5 整数的行通过');
  assert.deepEqual(skipped, [2, 3, 4, 5], '非法评分逐行跳过并报告行号，不影响其余合法行');
});

// 修复 1：spec §6 规定 Bonferroni 的 m 取该视图当前实际渲染的行数（折叠的行不计入），
// 不是「可判定 z 值」的行数。opponent 维度恰好两者相等（16 = 16），是既有测试的盲区；
// user（7 渲染行，仅 4 行可判定）与 deck（4 渲染行，仅 2 行可判定）才会暴露这个区别。
test('renderCross 的 Bonferroni 阈值取实际渲染行数，而非可判定 z 值的行数', () => {
  const byUser = renderCross(FULL, 'user', DECK_LABEL_OF);
  assert.equal((byUser.match(/data-cross-row=/g) || []).length, 7, 'user 维度渲染 7 行');
  assert.match(byUser, /同时比较 7 组/, 'm 应为渲染行数 7，不是可判定行数 4');
  assert.match(byUser, /z\s*≥\s*2\.69/, 'm=7 时阈值应为 bonferroniZ(7)=2.6901，而不是 bonferroniZ(4)=2.4977');

  const byDeck = renderCross(FULL, 'deck', DECK_LABEL_OF);
  assert.equal((byDeck.match(/data-cross-row=/g) || []).length, 4, 'deck 维度渲染 4 行');
  assert.match(byDeck, /同时比较 4 组/, 'm 应为渲染行数 4，不是可判定行数 2');
  assert.match(byDeck, /z\s*≥\s*2\.50/, 'm=4 时阈值应为 bonferroniZ(4)=2.4977，而不是 bonferroniZ(2)=2.2414');
});

// 修复 2：data.ts 的 parseJsonl 必须把缺失的 rating 归一为 null 再 push——
// server/stats-core.mjs 的 statistics() 用 `rating !== null` 判定「已评分」，
// undefined 会被误判为已评分，导致 rated 虚高、average/median 变成 NaN。
test('parseJsonl 把缺失的 rating 字段归一为 null，而不是保留 undefined', () => {
  const text = JSON.stringify({ id: 'a', deckId: 'd', decision: 'K' }); // 整行没有 rating 字段
  const { records, skipped } = parseJsonl(text);
  assert.deepEqual(skipped, []);
  assert.equal(records.length, 1);
  assert.equal(records[0].rating, null, '缺失的 rating 必须归一为 null');
  assert.notEqual('rating' in records[0] && records[0].rating, undefined);
});

test('renderOverview 对缺失 rating 字段的记录不产生字面量 NaN', () => {
  const text = JSON.stringify({ id: 'a', deckId: 'd', decision: 'K' }); // rating 字段整个缺失
  const { records } = parseJsonl(text);
  const html = renderOverview(records);
  assert.doesNotMatch(html, /NaN/, '缺失 rating 的记录必须被当作未评分处理，不应污染均分/中位数');
  assert.match(html, /—/, '唯一一条 Keep 且未评分时均分与中位数应显示破折号，而非 NaN');
});

// 修复 3：拖入的文件不校验 userName 类型时，非字符串会让 userLabel() 里的
// name.startsWith 抛出 TypeError，异常发生在 root.innerHTML 赋值之前，导致
// 页面冻结在旧内容且事件不再绑定（spec §8 要求局部降级，绝不整页崩）。
test('parseJsonl 拒绝非字符串 userName，其余字段合法的行不受影响', () => {
  const text = [
    JSON.stringify({ id: 'a', deckId: 'd', decision: 'K', userName: 'U1' }),
    JSON.stringify({ id: 'b', deckId: 'd', decision: 'K', userName: 42 }),
    JSON.stringify({ id: 'c', deckId: 'd', decision: 'K', userName: { bad: true } }),
    JSON.stringify({ id: 'd2', deckId: 'd', decision: 'K' }), // userName 整体缺失是合法的匿名记录
  ].join('\n');
  const { records, skipped } = parseJsonl(text);
  assert.deepEqual(records.map(r => r.id), ['a', 'd2'], 'userName 非字符串的行必须被跳过，undefined 仍然合法');
  assert.deepEqual(skipped, [2, 3], '跳过的行号应对应第 2、3 行（非字符串 userName）');
});

test('userLabel 对非字符串输入健壮，返回可显示文本而不抛出', () => {
  assert.doesNotThrow(() => userLabel(42));
  assert.doesNotThrow(() => userLabel(null));
  assert.doesNotThrow(() => userLabel(undefined));
  assert.doesNotThrow(() => userLabel({ toString: () => 'x' }));
  assert.equal(typeof userLabel(42), 'string');
  // 正常路径（合法字符串）行为不变
  assert.equal(userLabel('anon:12345678'), '旧匿名 12345678');
  assert.equal(userLabel('U1'), 'U1');
});

// 修复 4：spec §7.5 要求筛选栏在窄屏折叠为可展开区块。renderFilterBar 必须保持
// 纯函数，因此宽窄判定由调用方（analytics.ts）通过 window.matchMedia 得到后
// 以 open 参数传入，这里只验证 open=false/true 产出不同的 <details> 结构。
test('renderFilterBar 按 open 参数折叠或展开筛选 chip', () => {
  const closed = renderFilterBar(DESC, emptyFilters(), DECK_LABEL_OF, false);
  const open = renderFilterBar(DESC, emptyFilters(), DECK_LABEL_OF, true);
  assert.match(open, /<details class="fchips" open>/, 'open=true 时 <details> 应带 open 属性');
  assert.doesNotMatch(closed, /<details class="fchips" open>/, 'open=false 时 <details> 不应带 open 属性');
  assert.match(closed, /<details class="fchips">/);
  // <details> 折叠只是浏览器原生的视觉隐藏，标记内容本身不会消失——
  // 两种状态下 chip 内容应完全一致，只有 open 属性不同。
  assert.equal((closed.match(/data-chip=/g) || []).length, (open.match(/data-chip=/g) || []).length,
    '折叠态下 chip 仍应在标记里，只是默认不展开');
  assert.match(closed, /筛选条件 · (全部包含|已排除 \d+ 项)/, 'summary 文案应能看出这是筛选条件及其当前状态');
  // 不显式传 open 时默认展开，保持既有测试与调用方在不关心折叠态时的行为不变
  assert.match(renderFilterBar(DESC, emptyFilters(), DECK_LABEL_OF), /<details class="fchips" open>/);
});

test('renderDeckList 列出全部套牌与卡牌规模，并提供展开按钮', () => {
  const html = renderDeckList(DESC, DECK_LABEL_OF);
  assert.equal((html.match(/data-deck-row=/g) || []).length, 4);
  assert.equal((html.match(/data-deck-expand=/g) || []).length, 4);
  assert.match(html, /367 条/);
  assert.match(html, /deckId 才是唯一标识/, '必须说明字母只是显示序号');
  assert.doesNotMatch(html, /deck-detail/, '未指定展开项时不渲染详情');
  // fixture 的匿名 deckId 解不开，规模列降级为「无法解析」而不抛错
  assert.match(html, /无法解析/);
  assert.match(renderDeckList({ users: [], decks: [], opponents: [] }, DECK_LABEL_OF), /没有套牌/);
});

test('renderDeckList 展开指定套牌时就地插入详情', () => {
  const real = encodeDeck([['Forest', 24], ['Island', 36]]);
  const desc = { users: [], opponents: [], decks: [{ token: fnv1a(real), deckId: real, count: 5 }] };
  const closed = renderDeckList(desc, () => '套牌 A');
  assert.match(closed, /2 种 \/ 60 张/);
  assert.doesNotMatch(closed, /deck-detail/);
  const open = renderDeckList(desc, () => '套牌 A', real);
  assert.match(open, /deck-detail/);
  assert.match(open, /Island/);
  assert.ok(open.includes(real), '展开后必须给出完整 deckId 供跨部署复现');
  assert.match(open, /收起/, '展开态按钮文案应变为收起');
});

test('renderDeckDetail 按数量降序列出全部卡牌，坏标识降级不抛错', () => {
  const id = encodeDeck([['Forest', 20], ['Island', 30], ['Mox Opal', 4], ['Preordain', 6]]);
  const html = renderDeckDetail(id);
  const order = [...html.matchAll(/<span>([^<]+)<\/span><b>(\d+)<\/b>/g)].map(m => [m[1], Number(m[2])]);
  assert.deepEqual(order, [['Island', 30], ['Forest', 20], ['Preordain', 6], ['Mox Opal', 4]]);
  assert.ok(html.includes(id));
  assert.match(renderDeckDetail('km1.@@@坏标识'), /无法解析/);
  assert.doesNotThrow(() => renderDeckDetail('km1.DECK1'));
});

test('renderDeckDetail 转义牌名', () => {
  const id = encodeDeck([['<img src=x>', 30], ['Island', 30]]);
  const html = renderDeckDetail(id);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test('filterSummaryText 只有一处定义，供渲染与就地同步共用', () => {
  assert.equal(filterSummaryText(27, 27), '筛选条件 · 全部包含');
  assert.equal(filterSummaryText(26, 27), '筛选条件 · 已排除 1 项');
  assert.equal(filterSummaryText(0, 27), '筛选条件 · 已排除 27 项');
  assert.match(renderFilterBar(DESC, emptyFilters(), DECK_LABEL_OF), /全部包含/);
});

test('renderDeckList 的重命名态渲染输入框，默认名作为 placeholder', () => {
  const real = encodeDeck([['Forest', 24], ['Island', 36]]);
  const desc = { users: [], opponents: [], decks: [{ token: fnv1a(real), deckId: real, count: 5 }] };
  const idle = renderDeckList(desc, () => '套牌 A', '', '', () => '套牌 A');
  assert.doesNotMatch(idle, /data-deck-rename-input/);
  assert.match(idle, /data-deck-rename="/, '非编辑态应有重命名按钮');
  // 未改名：输入框留空，placeholder 给出默认名
  const editing = renderDeckList(desc, () => '套牌 A', '', real, () => '套牌 A');
  assert.match(editing, /data-deck-rename-input/);
  assert.match(editing, /value=""/);
  assert.match(editing, /placeholder="套牌 A"/);
  assert.match(editing, new RegExp(`maxlength="${DECK_NAME_MAX}"`));
  // 已改名：输入框预填自定义名
  const named = renderDeckList(desc, () => '主牌', '', real, () => '套牌 A');
  assert.match(named, /value="主牌"/);
});

test('renderDeckList 已改名时并列显示默认序号，便于与旧截图对照', () => {
  const real = encodeDeck([['Forest', 60]]);
  const desc = { users: [], opponents: [], decks: [{ token: fnv1a(real), deckId: real, count: 5 }] };
  const named = renderDeckList(desc, () => '主牌', '', '', () => '套牌 A');
  assert.match(named, /主牌/);
  assert.match(named, /<small class="muted">套牌 A<\/small>/, '改名后仍应能看到默认序号');
  const plain = renderDeckList(desc, () => '套牌 A', '', '', () => '套牌 A');
  assert.doesNotMatch(plain, /<small class="muted">/, '未改名时不重复显示同一个名字');
});

test('renderDeckList 超过 5 副套牌时列表可滚动', () => {
  const mk = n => ({ token: 'tok' + n, deckId: 'km1.D' + n, count: 100 - n });
  const few = { users: [], opponents: [], decks: Array.from({ length: DECK_ROWS_VISIBLE }, (_, i) => mk(i)) };
  const many = { users: [], opponents: [], decks: Array.from({ length: DECK_ROWS_VISIBLE + 4 }, (_, i) => mk(i)) };
  assert.doesNotMatch(renderDeckList(few, d => d, '', '', d => d), /overflow-y/, '不超过 5 副时不加滚动');
  const html = renderDeckList(many, d => d, '', '', d => d);
  assert.match(html, /overflow-y:auto/);
  assert.match(html, new RegExp(`共 ${DECK_ROWS_VISIBLE + 4} 副套牌`), '滚动时应说明总数');
  assert.equal((html.match(/data-deck-row=/g) || []).length, DECK_ROWS_VISIBLE + 4, '滚动只影响可视高度，全部行仍在标记里');
});

test('renderDeckList 转义自定义名，防止注入', () => {
  const real = encodeDeck([['Forest', 60]]);
  const desc = { users: [], opponents: [], decks: [{ token: fnv1a(real), deckId: real, count: 1 }] };
  const evil = () => '<img src=x onerror=alert(1)>';
  for (const html of [renderDeckList(desc, evil, '', '', () => '套牌 A'),
                      renderDeckList(desc, evil, '', real, () => '套牌 A')]) {
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img/);
  }
});
