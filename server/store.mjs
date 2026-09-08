import { userIdentity } from './users.mjs';
import { drawOpponent } from './opponents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID,createHash } from 'node:crypto';
import { ALGORITHM,decodeDeck,draw,drawScenario,decisionKey,handKey,statistics } from './core.mjs';
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function openStore(path) {
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE);
 CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS cards(name TEXT PRIMARY KEY,json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS decks(id TEXT PRIMARY KEY,cards TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY,deckId TEXT NOT NULL,handKey TEXT NOT NULL,userId TEXT NOT NULL,json TEXT NOT NULL,UNIQUE(deckId,handKey,userId));
 CREATE INDEX IF NOT EXISTS decisions_hand ON decisions(deckId,handKey);`);
 db.prepare('INSERT OR IGNORE INTO meta VALUES (?,?)').run('instanceId',randomUUID());
 const instanceId=db.prepare('SELECT value FROM meta WHERE key=?').get('instanceId').value;
 const remember=id=>db.prepare('INSERT OR IGNORE INTO decks VALUES (?,?)').run(id,JSON.stringify(decodeDeck(id)));
 function registerUser(value){
  const user=userIdentity(value);
  db.prepare('INSERT OR IGNORE INTO users VALUES (?,?)').run(user.userId,user.userName);
  return user;
 }
 function validate(r) {
  if(!r||![1,2,3].includes(r.v)||!uuid(r.id)||!uuid(r.userId)||!uuid(r.instanceId))throw Error('记录版本或标识无效');
  if(r.userName!==undefined){
   const expected=userIdentity(r.userName);
   if(expected.userName!==r.userName || expected.userId!==r.userId)throw Error('用户 ID 与内部标识不一致');
  }
  if(r.algorithm!==ALGORITHM||!['K','M'].includes(r.decision)||!(r.rating===null||(Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5))||(r.decision==='M'&&r.rating!==null))throw Error('决定或评分无效');
  if(r.v===1 && r.scenario!==null)throw Error('v1 数据的场景必须为空');
  if(r.v>=2){
   const expected=drawScenario(r.deckId,r.seed,r.index);
   if(!r.scenario || Object.keys(r.scenario).length!==2 || r.scenario.algorithm!==expected.algorithm || r.scenario.onPlay!==expected.onPlay)throw Error('先后手信息与种子不一致');
  }
  if(r.v===3){
   if(!r.opponent || Object.keys(r.opponent).length!==3)throw Error('对手信息缺失或无效');
   const expected=drawOpponent(r.deckId,r.seed,r.index,r.opponent.setId);
   if(!expected || r.opponent.algorithm!==expected.algorithm || r.opponent.type!==expected.type)throw Error('对手类型与集合或种子不一致');
  }else if(r.opponent!==undefined && r.opponent!==null)throw Error('旧版记录不能包含对手信息');
  for(const t of [r.createdAt,r.updatedAt])if(typeof t!=='string'||!Number.isFinite(Date.parse(t))||new Date(t).toISOString()!==t)throw Error('时间格式无效');
  if(r.updatedAt<r.createdAt)throw Error('更新时间早于创建时间');
  const hand=draw(r.deckId,r.seed,r.index,r.algorithm);
  if(JSON.stringify(hand)!==JSON.stringify(r.hand)||handKey(hand)!==r.handKey)throw Error('记录中的手牌与种子不一致');
  return r;
 }
 const existing=(id,key,user)=>db.prepare('SELECT json FROM decisions WHERE deckId=? AND handKey=? AND userId=?').get(id,key,user);
 function write(r){remember(r.deckId);if(r.userName!==undefined)registerUser(r.userName);db.prepare('INSERT INTO decisions VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json').run(r.id,r.deckId,decisionKey(r.hand,r.scenario,r.opponent??null),r.userId,JSON.stringify(r));}
 return {db,remember,instanceId,registerUser,
  users(){return db.prepare(`SELECT ids.id AS userId,u.name AS userName,COUNT(d.id) AS count
   FROM (SELECT id FROM users UNION SELECT userId FROM decisions) ids
   LEFT JOIN users u ON u.id=ids.id LEFT JOIN decisions d ON d.userId=ids.id
   GROUP BY ids.id ORDER BY u.name,ids.id`).all();},
  userDecks(userId){
   if(!uuid(userId))throw Error('用户标识无效');
   return db.prepare("SELECT deckId,COUNT(*) AS recordCount FROM decisions WHERE userId=? GROUP BY deckId ORDER BY MAX(json_extract(json,'$.updatedAt')) DESC,deckId").all(userId).map(row=>{
    const cards=decodeDeck(row.deckId);
    const summary=[...cards].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name,n])=>`${name} ×${n}`).join(' / ');
    return {...row,totalCards:cards.reduce((n,c)=>n+c[1],0),shortId:createHash('sha256').update(row.deckId).digest('hex').slice(0,8),summary};
   });
  },
  userDeckStats(userId,deckId){
   if(!uuid(userId))throw Error('用户标识无效');
   const cards=decodeDeck(deckId);
   const records=db.prepare('SELECT json FROM decisions WHERE userId=? AND deckId=?').all(userId,deckId).map(r=>JSON.parse(r.json));
   return {deckId,cards,...statistics(records)};
  },
  history(userId,offset=0){
   if(!uuid(userId))throw Error('用户标识无效');
   if(!Number.isSafeInteger(offset)||offset<0)throw Error('分页参数无效');
   const total=db.prepare('SELECT COUNT(*) AS n FROM decisions WHERE userId=?').get(userId).n;
   const records=db.prepare("SELECT json FROM decisions WHERE userId=? ORDER BY json_extract(json,'$.updatedAt') DESC,id LIMIT 50 OFFSET ?").all(userId,offset).map(r=>JSON.parse(r.json));
   return {total,offset,records};
  },
  save(input){
   let identity=null;
   if(input.userName!==undefined){identity=userIdentity(input.userName);input={...input,...identity};}
   const hand=draw(input.deckId,input.seed,input.index),scenario=drawScenario(input.deckId,input.seed,input.index),opponent=drawOpponent(input.deckId,input.seed,input.index,input.opponentSetId??null),old=existing(input.deckId,decisionKey(hand,scenario,opponent),input.userId),prev=old?JSON.parse(old.json):null,now=new Date().toISOString();
   const record=validate({v:opponent?3:2,id:prev?.id||randomUUID(),instanceId:prev?.instanceId||instanceId,userId:input.userId,...(identity?{userName:identity.userName}:{}),deckId:input.deckId,algorithm:ALGORITHM,seed:input.seed,index:input.index,hand,handKey:handKey(hand),decision:input.decision,rating:input.rating,scenario,...(opponent?{opponent}:{}),createdAt:prev?.createdAt||now,updatedAt:now});
   write(record);return record;
  },
  stats(id,hand,user,scenario=null,opponent=null){return statistics(db.prepare('SELECT json FROM decisions WHERE deckId=? AND handKey=? AND userId<>?').all(id,decisionKey(hand,scenario,opponent),user).map(r=>JSON.parse(r.json)));},
  export(userId=null){if(userId!==null&&!uuid(userId))throw Error('用户标识无效');return (userId===null?db.prepare('SELECT json FROM decisions ORDER BY id').all():db.prepare('SELECT json FROM decisions WHERE userId=? ORDER BY id').all(userId)).map(r=>r.json).join('\n');},
  import(text){
   if(typeof text!=='string')throw Error('需要 JSONL 文本');
   const lines=text.split(/\r?\n/).filter(s=>s.trim());if(lines.length>10000)throw Error('单次最多导入 10000 条');
   const records=lines.map((line,i)=>{try{return validate(JSON.parse(line));}catch(e){throw Error(`第 ${i+1} 条：${e.message}`);}});
   let added=0,skipped=0;const conflicts=[];db.exec('BEGIN IMMEDIATE');
   try{
    for(const r of records){
     const old=db.prepare('SELECT json FROM decisions WHERE id=?').get(r.id)||existing(r.deckId,decisionKey(r.hand,r.scenario,r.opponent??null),r.userId);
     if(old){const p=JSON.parse(old.json);if(Object.keys(p).every(k=>JSON.stringify(p[k])===JSON.stringify(r[k]))){skipped++;continue;}conflicts.push(r.id);continue;}
     write(r);added++;
    }
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
   return {added,skipped,conflicts};
  }
 };
}
