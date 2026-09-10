// 一次性脚本：从真实 JSONL 导出生成匿名化的测试 fixture。
// 用法：node scripts/make-fixture.mjs <源1> <目标1> [<源2> <目标2> ...]
// 多组源/目标共享同一套匿名映射，因此跨文件的记录关系(子集、重叠)得以保留。
//
// 匿名化：userName -> U1..Un(按首次出现顺序)，userId -> 合成 UUID，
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
