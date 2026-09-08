import { createHash } from 'node:crypto';

export const ALGORITHM = 'sha256-fy-v1';
export const normalize = s => s.normalize('NFC').trim().replace(/\s+/g, ' ');
export function canonical(cards) {
  if (!Array.isArray(cards) || cards.length > 1000) throw Error('套牌格式错误');
  const counts = new Map();
  for (const row of cards) {
    if (!Array.isArray(row) || row.length !== 2) throw Error('卡牌格式错误');
    const [name, count] = row;
    if (typeof name !== 'string' || !normalize(name) || name.length > 200 || !Number.isSafeInteger(count) || count < 1) throw Error('牌名或数量无效');
    const key = normalize(name);
    counts.set(key, (counts.get(key) || 0) + count);
  }
  const total = [...counts.values()].reduce((a,b) => a+b,0);
  if (total < 60 || total > 10000) throw Error('套牌需要 60～10000 张牌');
  return [...counts].sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
}
export function parseDeck(text) {
  if (typeof text !== 'string' || text.length > 200000) throw Error('套牌文本过长或无效');
  return canonical(text.split(/\r?\n/).flatMap((line,i) => {
    if (!line.trim()) return [];
    const match = line.trim().match(/^(\d+)\s+(.+)$/);
    if (!match) throw Error(`第 ${i+1} 行应为：数量 牌名`);
    return [[match[2], Number(match[1])]];
  }));
}
export function encodeDeck(cards) {
  return 'km1.' + Buffer.from(JSON.stringify({v:1,cards:canonical(cards)})).toString('base64url');
}
export function decodeDeck(id) {
  if (typeof id !== 'string' || id.length > 300000 || !/^km1\.[\w-]+$/.test(id)) throw Error('套牌标识无效');
  const parsed = JSON.parse(Buffer.from(id.slice(4),'base64url').toString('utf8'));
  if (parsed.v !== 1 || encodeDeck(parsed.cards) !== id) throw Error('套牌标识不是规范的 v1 编码');
  return parsed.cards;
}
export function draw(deckId, seed = 'default', index = '1', algorithm = ALGORITHM) {
  if (algorithm !== ALGORITHM) throw Error('不支持的抽牌算法版本');
  if (typeof seed !== 'string' || !seed.length || seed.length > 200) throw Error('种子需为 1～200 个字符');
  if (typeof index !== 'string' || !/^[1-9]\d{0,29}$/.test(index)) throw Error('起手编号需为 1～30 位正整数');
  const deck = decodeDeck(deckId).flatMap(([name,n]) => Array(n).fill(name));
  let counter = 0, offset = 32, block;
  const next = () => {
    if (offset === 32) {
      block = createHash('sha256').update(JSON.stringify([algorithm,deckId,seed,index,counter++]),'utf8').digest();
      offset = 0;
    }
    const x = block.readUInt32BE(offset); offset += 4; return x;
  };
  for (let i=0;i<7;i++) {
    const n=deck.length-i, limit=Math.floor(4294967296/n)*n;
    let x; do { x=next(); } while (x>=limit);
    const j=i+x%n;
    [deck[i],deck[j]]=[deck[j],deck[i]];
  }
  return deck.slice(0,7);
}
// Domain-separated coin flip: adding this never consumes the card draw stream.
export function drawScenario(deckId, seed = 'default', index = '1') {
  decodeDeck(deckId);
  if (typeof seed !== 'string' || !seed.length || seed.length > 200) throw Error('种子需为 1～200 个字符');
  if (typeof index !== 'string' || !/^[1-9]\d{0,29}$/.test(index)) throw Error('起手编号需为 1～30 位正整数');
  const algorithm = 'sha256-play-draw-v1';
  const hash = createHash('sha256').update(JSON.stringify([algorithm,deckId,seed,index]),'utf8').digest();
  return {algorithm, onPlay: (hash[0] & 1) === 0};
}
// Legacy records retain their original key; unknown turn order is a separate group.
export function decisionKey(hand, scenario, opponent=null) {
  const base = scenario === null ? handKey(hand) : JSON.stringify([handKey(hand),scenario.algorithm,scenario.onPlay]);
  return opponent === null ? base : JSON.stringify([base,opponent.algorithm,opponent.setId,opponent.type]);
}
export const handKey = hand => JSON.stringify([...hand].sort());
export function statistics(records) {
  const keep=records.filter(r=>r.decision==='K');
  const scores=keep.filter(r=>r.rating!==null).map(r=>r.rating).sort((a,b)=>a-b);
  const stars=Array.from({length:5},(_,i)=>keep.filter(r=>r.rating===i+1).length);
  return {total:records.length,keep:keep.length,mulligan:records.length-keep.length,stars,
    unrated:keep.length-scores.length,rated:scores.length,
    average:scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:null,
    median:scores.length?(scores[Math.floor((scores.length-1)/2)]+scores[Math.floor(scores.length/2)])/2:null};
}
