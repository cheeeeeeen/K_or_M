import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { encodeDeck,draw,drawScenario } from '../server/core.mjs';
import { parseOpponents,encodeOpponents,decodeOpponents,drawOpponent,opponentSet } from '../server/opponents.mjs';
import { openStore } from '../server/store.mjs';
const deckId=encodeDeck([['Forest',60]]);
const setId=encodeOpponents(parseOpponents('Aggro 25%\nControl 75%'));

test('percentage precision, exact normalization, duplicates, ignored Others and reversible canonical identity',()=>{
 assert.deepEqual(decodeOpponents(setId),[['Aggro',1],['Control',3]]);
 assert.equal(encodeOpponents(parseOpponents('Control 0.30\nAggro 0.05\nAggro 0.05\n oThErS 90%')),setId);
 assert.equal(encodeOpponents(parseOpponents('Control 30%\nAggro 10%\nOther 60%\nZero 0%')),setId);
 assert.deepEqual(parseOpponents('A 0.0001\nB 99.99%'),[['A',1],['B',9999]]);
 assert.throws(()=>parseOpponents('A 0.00001'));assert.throws(()=>parseOpponents('A 0.001%'));
 for(const text of ['Others 100%','A 0%','A -10%','A 101%','A NaN','A 10','A'])assert.throws(()=>parseOpponents(text));
 assert.throws(()=>decodeOpponents(setId+'='));assert.throws(()=>drawOpponent(deckId,'default','1',''));
 const sample=readFileSync(new URL('../examples/scg-dallas-metagame.txt',import.meta.url),'utf8');
 const entries=parseOpponents(sample),set=opponentSet(encodeOpponents(entries));
 assert.equal(entries.length,15);assert.equal(set.total,672);
 assert.equal(entries.find(r=>r[0]==='Izzet Prowess')[1],102);
 assert.ok(entries.every(r=>!/^others?$/i.test(r[0])));
});

test('weighted replay uses an independent domain and preserves existing hand/turn order',()=>{
 const hand=draw(deckId,'default','1'),scenario=drawScenario(deckId,'default','1');
 assert.equal(drawOpponent(deckId,'default','1'),null);
 const sequence=Array.from({length:8},(_,i)=>drawOpponent(deckId,'default',String(i+1),setId).type);
 // Vector independently calculated using Python hashlib.
 assert.deepEqual(sequence,['Aggro','Control','Control','Control','Aggro','Control','Control','Aggro']);
 let aggro=0;
 for(let i=1;i<=2000;i++)if(drawOpponent(deckId,'default',String(i),setId).type==='Aggro')aggro++;
 assert.ok(aggro>400&&aggro<600,`Unexpected 25% share: ${aggro}/2000`);
 const onlyA=encodeOpponents(parseOpponents('A 100%')),onlyB=encodeOpponents(parseOpponents('B 100%'));
 assert.equal(drawOpponent(deckId,'default','1',onlyA).type,'A');
 assert.equal(drawOpponent(deckId,'default','1',onlyB).type,'B');
 assert.deepEqual(draw(deckId,'default','1'),hand);assert.deepEqual(drawScenario(deckId,'default','1'),scenario);
 assert.equal(drawOpponent(deckId,'default','1',setId).type,sequence[0]);
});

test('v3 records retain collection, separate stats, round-trip and reject forged opponents without touching old data',()=>{
 const store=openStore(':memory:'),other=openStore(':memory:');
 try{
  const input={deckId,seed:'default',index:'1',userId:randomUUID(),decision:'K',rating:4};
  const legacy=store.save(input),a=store.save({...input,opponentSetId:setId});
  assert.equal(legacy.v,2);assert.equal(legacy.opponent,undefined);assert.equal(a.v,3);assert.equal(a.opponent.setId,setId);
  assert.deepEqual(a.hand,legacy.hand);assert.deepEqual(a.scenario,legacy.scenario);
  assert.equal(store.save({...input,opponentSetId:setId}).id,a.id);
  const secondId=encodeOpponents(parseOpponents('Other Matchup 100%'));
  const b=store.save({...input,opponentSetId:secondId,decision:'M',rating:null});
  const viewer=randomUUID();
  assert.equal(store.stats(deckId,a.hand,viewer,a.scenario,a.opponent).keep,1);
  assert.equal(store.stats(deckId,b.hand,viewer,b.scenario,b.opponent).mulligan,1);
  assert.equal(store.stats(deckId,legacy.hand,viewer,legacy.scenario).total,1);
  const exported=store.export();assert.equal(other.import(exported).added,3);assert.equal(other.import(exported).skipped,3);assert.equal(other.export(),exported);
  for(const opponent of [{...a.opponent,type:'Forged'},{...a.opponent,setId:null},{...a.opponent,algorithm:'bad'}])assert.throws(()=>other.import(JSON.stringify({...a,id:randomUUID(),opponent})));
  assert.equal(other.export(),exported);
 }finally{store.db.close();other.db.close();}
});
