import { createHash } from 'node:crypto';

export const ALGORITHM = 'sha256-fy-v1';
export const PLAY_DRAW_ALGORITHM = 'sha256-play-draw-v1';
export const HAND_SIZE_ALGORITHM = 'sha256-hand-size-v1';
export const DECISIONS = ['snap_keep', 'keep', 'neutral', 'mulligan', 'snap_mull'];
export const KEEP_DECISIONS = new Set(['snap_keep', 'keep']);
export const DECISION_LABELS = {
  snap_keep: '秒接',
  keep: '可接',
  neutral: '中立',
  mulligan: '可调',
  snap_mull: '秒调',
};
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
function assertReplayInputs(deckId, seed, index) {
  decodeDeck(deckId);
  if (typeof seed !== 'string' || !seed.length || seed.length > 200) throw Error('种子需为 1～200 个字符');
  if (typeof index !== 'string' || !/^[1-9]\d{0,29}$/.test(index)) throw Error('起手编号需为 1～30 位正整数');
}
export function draw(deckId, seed = 'default', index = '1', algorithm = ALGORITHM) {
  if (algorithm !== ALGORITHM) throw Error('不支持的抽牌算法版本');
  assertReplayInputs(deckId, seed, index);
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
export function drawPlayDraw(deckId, seed = 'default', index = '1') {
  assertReplayInputs(deckId, seed, index);
  const hash = createHash('sha256').update(JSON.stringify([PLAY_DRAW_ALGORITHM,deckId,seed,index]),'utf8').digest();
  return (hash[0] & 1) === 0;
}
// Independent 60/24/16 hand-size domain. Weights are part of the algorithm version.
export function drawHandSize(deckId, seed = 'default', index = '1') {
  assertReplayInputs(deckId, seed, index);
  const n = 100, limit = Math.floor(4294967296 / n) * n;
  let counter = 0, x;
  do {
    x = createHash('sha256').update(JSON.stringify([HAND_SIZE_ALGORITHM,deckId,seed,index,counter++]),'utf8').digest().readUInt32BE(0);
  } while (x >= limit);
  const ticket = x % n;
  if (ticket < 60) return 7;
  if (ticket < 84) return 6;
  return 5;
}
export function drawScenario(deckId, seed = 'default', index = '1') {
  return {
    algorithm: PLAY_DRAW_ALGORITHM,
    onPlay: drawPlayDraw(deckId, seed, index),
    handSizeAlgorithm: HAND_SIZE_ALGORITHM,
    handSize: drawHandSize(deckId, seed, index),
  };
}
export function bottomsNeeded(decision, handSize) {
  return KEEP_DECISIONS.has(decision) ? 7 - handSize : 0;
}
export function normalizeBottoms(hand, decision, handSize, bottoms) {
  if (!DECISIONS.includes(decision)) throw Error('决定无效');
  if (![5,6,7].includes(handSize)) throw Error('起手数量无效');
  const need = bottomsNeeded(decision, handSize);
  const list = bottoms == null ? [] : bottoms;
  if (!Array.isArray(list) || list.some(name => typeof name !== 'string' || !name)) throw Error('放回的牌格式无效');
  if (need === 0) {
    if (list.length) throw Error('当前决定不需要放回牌');
    return [];
  }
  if (list.length !== need) throw Error(`需要放回 ${need} 张牌`);
  const pool = [...hand];
  for (const name of list) {
    const i = pool.indexOf(name);
    if (i < 0) throw Error('放回的牌必须来自这七张');
    pool.splice(i, 1);
  }
  return [...list].sort();
}
export function decisionKey(hand, scenario, opponent=null) {
  return JSON.stringify([
    handKey(hand),
    scenario.algorithm,
    scenario.onPlay,
    scenario.handSizeAlgorithm,
    scenario.handSize,
    opponent?.setId ?? null,
    opponent?.type ?? null,
  ]);
}
export const handKey = hand => JSON.stringify([...hand].sort());
export function statistics(records) {
  const counts = Object.fromEntries(DECISIONS.map(decision => [decision, 0]));
  for (const record of records) {
    if (counts[record.decision] === undefined) continue;
    counts[record.decision]++;
  }
  return { total: records.length, counts };
}
