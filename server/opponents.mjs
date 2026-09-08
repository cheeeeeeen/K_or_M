import { createHash } from 'node:crypto';
import { normalize, drawScenario } from './core.mjs';

const MAX_WEIGHT = 10000000;
const gcd = (a,b) => b ? gcd(b,a%b) : a;
const ignored = name => /^others?$/i.test(name);

// Reduced integer ratios preserve normalization exactly, without floating-point drift.
export function canonicalOpponents(rows) {
  if (!Array.isArray(rows) || rows.length > 1000) throw Error('对手集合最多支持 1000 行');
  const weights = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string') throw Error('对手集合格式无效');
    const name = normalize(row[0]), weight = row[1];
    if (!name || name.length > 200) throw Error('套牌类型需为 1～200 个字符');
    if (ignored(name)) continue;
    if (!Number.isSafeInteger(weight) || weight < 0 || weight > MAX_WEIGHT) throw Error('对手权重无效');
    if (weight) weights.set(name,(weights.get(name)||0)+weight);
  }
  const entries = [...weights].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const total = entries.reduce((sum,r)=>sum+r[1],0);
  if (!total || total > MAX_WEIGHT) throw Error('忽略 Other/Others 后，至少需要一个正占比类型；权重总和不能超过 10000000');
  const divisor = entries.reduce((d,r)=>gcd(d,r[1]),0);
  return entries.map(([name,weight])=>[name,weight/divisor]);
}

export function parseOpponents(text) {
  if (typeof text !== 'string' || text.length > 250000) throw Error('对手集合文本过长或无效');
  const rows = text.split(/\r?\n/).flatMap((line,i)=>{
    if (!line.trim()) return [];
    const match = line.trim().match(/^(.+?)\s+(\S+)$/);
    if (!match) throw Error(`第 ${i+1} 行应为：套牌类型 占比（例如 Izzet Prowess 10.20%）`);
    const name = normalize(match[1]), value = match[2];
    if (ignored(name)) return [];
    // 0.0001 = 0.01%; reject excess precision instead of silently rounding.
    const percent = value.endsWith('%');
    const number = percent ? value.slice(0,-1) : value;
    if (!(percent ? /^\d+(?:\.\d{1,2})?$/ : /^\d+(?:\.\d{1,4})?$/).test(number)) throw Error(`第 ${i+1} 行占比最多精确到 0.01%（或小数 0.0001）`);
    const [whole, fraction=''] = number.split('.');
    const units = Number(whole)*(percent?100:10000)+Number(fraction.padEnd(percent?2:4,'0'));
    if (!Number.isSafeInteger(units) || units > 10000) throw Error(`第 ${i+1} 行占比需在 0～100%（或 0～1）之间`);
    return [[name,units]];
  });
  return canonicalOpponents(rows);
}

export function encodeOpponents(rows) {
  return 'kmo1.'+Buffer.from(JSON.stringify({v:1,opponents:canonicalOpponents(rows)}),'utf8').toString('base64url');
}
export function decodeOpponents(id) {
  if (typeof id !== 'string' || id.length > 400000 || !/^kmo1\.[\w-]+$/.test(id)) throw Error('对手集合标识无效');
  const data = JSON.parse(Buffer.from(id.slice(5),'base64url').toString('utf8'));
  if (data.v!==1 || encodeOpponents(data.opponents)!==id) throw Error('对手集合标识不是规范的 v1 编码');
  return data.opponents;
}
export function opponentSet(id) {
  const entries=decodeOpponents(id);
  return {id,entries,total:entries.reduce((sum,r)=>sum+r[1],0)};
}
export function drawOpponent(deckId,seed='default',index='1',setId=null) {
  if (setId===null || setId===undefined) return null;
  drawScenario(deckId,seed,index); // Validate existing replay inputs without changing either stream.
  const {entries,total}=opponentSet(setId), algorithm='sha256-opponent-v1';
  const limit=Math.floor(4294967296/total)*total;
  let counter=0, x;
  do {
    x=createHash('sha256').update(JSON.stringify([algorithm,deckId,seed,index,setId,counter++]),'utf8').digest().readUInt32BE(0);
  } while (x>=limit);
  let ticket=x%total;
  for (const [type,weight] of entries) {
    if(ticket<weight)return {algorithm,setId,type};
    ticket-=weight;
  }
  throw Error('对手抽选失败');
}
