import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseDeck,encodeDeck,decodeDeck,draw,drawScenario,statistics } from '../server/core.mjs';
import { openStore } from '../server/store.mjs';
import { selectCard,cardResolver } from '../server/cards.mjs';
const deckId=encodeDeck([['Forest',30],['Island',30]]);
test('canonical deck is reversible, order independent and duplicate rows merge',()=>{
 assert.equal(encodeDeck(parseDeck('30 Island\n\n10 Forest\n20 Forest')),deckId);
 assert.deepEqual(decodeDeck(deckId),[['Forest',30],['Island',30]]);
 assert.throws(()=>parseDeck('59 Forest'));assert.throws(()=>parseDeck('0 Island\n60 Forest'));
 assert.throws(()=>parseDeck('60 Forest\nSideboard'));assert.throws(()=>decodeDeck(deckId+'='));
});
test('fixed draw vector and random access',()=>{
 const expected=draw(deckId,'default','1');
 assert.deepEqual(expected,['Forest','Island','Island','Forest','Forest','Island','Forest']);
 draw(deckId,'another','999');assert.deepEqual(draw(deckId,'default','1'),expected);
 assert.throws(()=>draw(deckId,'default','01'));assert.throws(()=>draw(deckId,'default','0'));assert.throws(()=>draw(deckId,'default','1','v2'));
 assert.notDeepEqual(draw(deckId,'default','2'),expected);
});
test('sampling without replacement never exceeds available copies',()=>{
 const id=encodeDeck([['Forest',59],['Rare',1]]);
 for(let i=1;i<=500;i++){const h=draw(id,'default',String(i));assert.equal(h.length,7);assert.ok(h.filter(n=>n==='Rare').length<=1);}
});
test('statistics exclude skipped ratings from mean and median',()=>{
 const s=statistics([{decision:'K',rating:5},{decision:'K',rating:4},{decision:'K',rating:null},{decision:'M',rating:null}]);
 assert.equal(s.total,4);assert.equal(s.keep,3);assert.equal(s.unrated,1);assert.equal(s.average,4.5);assert.equal(s.median,4.5);assert.deepEqual(s.stars,[0,0,0,1,1]);
 assert.equal(statistics([]).median,null);assert.equal(statistics([{decision:'K',rating:null}]).average,null);
});
test('SQLite survives reopen; retries, exclusions, imports, conflicts and validation',()=>{
 const dir=mkdtempSync(join(tmpdir(),'km-test-'));let store=openStore(join(dir,'test.sqlite'));
 try{
  const userId=randomUUID(),input={deckId,seed:'default',index:'1',userId,decision:'K',rating:5};
  const first=store.save(input);const again=store.save({...input,rating:4});assert.equal(first.id,again.id);
  assert.equal(store.stats(deckId,first.hand,userId,first.scenario).total,0);
  store.save({...input,userId:randomUUID(),decision:'M',rating:null});assert.equal(store.stats(deckId,first.hand,userId,first.scenario).mulligan,1);
  assert.throws(()=>store.save({...input,decision:'M',rating:5}));assert.throws(()=>store.save({...input,rating:0}));
  const exported=store.export();store.db.close();store=openStore(join(dir,'test.sqlite'));assert.equal(store.export(),exported);
  assert.equal(store.import(exported).skipped,2);
  const altered={...again,rating:1};assert.equal(store.import(JSON.stringify(altered)).conflicts.length,1);
  const invalid={...again,id:randomUUID(),hand:['forged']};assert.throws(()=>store.import(JSON.stringify(invalid)));assert.equal(store.export(),exported);
  const other=openStore(':memory:');try{assert.equal(other.import(exported).added,2);assert.equal(other.export(),exported);}finally{other.db.close();}
 }finally{store.db.close();rmSync(dir,{recursive:true,force:true});}
});
test('card resolver requires exact names and supports Chinese aliases',async()=>{
 const items=[{name:'Forest Bear',oracle_id:'bear'},{name:'Forest',oracle_id:'forest',zhs_name:'树林',image_uris:{normal:'https://images.mtgch.com/test'}}];
 assert.equal(selectCard(items,'forest').name,'Forest');assert.equal(selectCard(items,'树林').name,'Forest');assert.throws(()=>selectCard(items,'Fore'));
 const store=openStore(':memory:');let calls=0;
 try{const resolve=cardResolver(store.db,async()=>{calls++;return {ok:true,json:async()=>({items,total_pages:1})};});await resolve('Forest');await resolve('Forest');assert.equal(calls,1);}finally{store.db.close();}
});

test('play/draw has a fixed independent sequence and validates replay inputs',()=>{
 // Independently checked with Python hashlib; old seven-card vector remains above.
 assert.deepEqual(Array.from({length:8},(_,i)=>drawScenario(deckId,'default',String(i+1)).onPlay),[true,true,true,true,true,false,true,false]);
 const reordered=encodeDeck([['Island',30],['Forest',30]]);
 assert.deepEqual(drawScenario(reordered,'default','6'),drawScenario(deckId,'default','6'));
 drawScenario(deckId,'elsewhere','999');
 assert.equal(drawScenario(deckId,'default','6').onPlay,false);
 assert.throws(()=>drawScenario(deckId,'','1'));assert.throws(()=>drawScenario(deckId,'default','01'));assert.throws(()=>drawScenario('bad','default','1'));
});
test('turn order separates decisions and statistics, preserves legacy records, and rejects forged imports',()=>{
 const store=openStore(':memory:');const other=openStore(':memory:');
 try{
  const id=encodeDeck([['Forest',60]]),userId=randomUUID();
  const input={deckId:id,seed:'default',index:'1',userId,decision:'K',rating:5};
  const first=store.save(input);
  let opposite='2';while(drawScenario(id,'default',opposite).onPlay===first.scenario.onPlay)opposite=String(Number(opposite)+1);
  const second=store.save({...input,index:opposite,decision:'M',rating:null});
  assert.notEqual(first.id,second.id);assert.deepEqual(first.hand,second.hand);
  assert.equal(store.save(input).id,first.id);
  const viewer=randomUUID();
  assert.equal(store.stats(id,first.hand,viewer,first.scenario).keep,1);
  assert.equal(store.stats(id,first.hand,viewer,second.scenario).mulligan,1);
  const legacy={...first,v:1,id:randomUUID(),scenario:null};
  assert.equal(store.import(JSON.stringify(legacy)).added,1);
  assert.equal(store.stats(id,first.hand,viewer,first.scenario).total,1);
  assert.equal(store.stats(id,first.hand,viewer,null).total,1);
  const exported=store.export();assert.equal(other.import(exported).added,3);assert.equal(other.export(),exported);
  assert.throws(()=>other.import(JSON.stringify({...first,id:randomUUID(),scenario:{...first.scenario,onPlay:!first.scenario.onPlay}})),/先后手/);
  assert.equal(other.export(),exported);
 }finally{store.db.close();other.db.close();}
});
