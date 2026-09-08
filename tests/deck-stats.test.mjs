import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.mjs';
import { encodeDeck,drawScenario } from '../server/core.mjs';
import { encodeOpponents } from '../server/opponents.mjs';

test('own deck statistics isolate user and deck, aggregate scenes and handle skipped ratings and edits',()=>{
 const store=openStore(':memory:');try{
  const user=store.registerUser('deck-owner'),empty=store.registerUser('empty');
  const deckId=encodeDeck([['Forest',60]]),otherDeck=encodeDeck([['Island',60]]);
  const input={userName:user.userName,deckId,seed:'default',index:'1',decision:'K',rating:5};
  const first=store.save(input);let opposite='2';
  while(drawScenario(deckId,'default',opposite).onPlay===first.scenario.onPlay)opposite=String(Number(opposite)+1);
  store.save({...input,index:opposite,rating:1});
  store.save({...input,opponentSetId:encodeOpponents([['Aggro',1]]),rating:null});
  store.save({...input,opponentSetId:encodeOpponents([['Control',1]]),decision:'M',rating:null});
  store.save({...input,deckId:otherDeck,rating:2});
  store.save({...input,userName:'another-user',rating:1});
  const s=store.userDeckStats(user.userId,deckId);
  assert.equal(s.total,4);assert.equal(s.keep,3);assert.equal(s.mulligan,1);
  assert.deepEqual(s.stars,[1,0,0,0,1]);assert.equal(s.unrated,1);assert.equal(s.rated,2);
  assert.equal(s.average,3);assert.equal(s.median,3);assert.deepEqual(s.cards,[['Forest',60]]);
  const decks=store.userDecks(user.userId);assert.equal(decks.length,2);
  assert.equal(decks.find(d=>d.deckId===deckId).recordCount,4);
  assert.equal(store.userDeckStats(user.userId,otherDeck).average,2);
  store.save({...input,rating:4});const updated=store.userDeckStats(user.userId,deckId);
  assert.equal(updated.total,4);assert.equal(updated.average,2.5);assert.equal(updated.median,2.5);
  assert.deepEqual(store.userDecks(empty.userId),[]);
  assert.equal(store.userDeckStats(empty.userId,deckId).average,null);
  assert.throws(()=>store.userDecks('bad'));assert.throws(()=>store.userDeckStats(user.userId,'bad'));
 }finally{store.db.close();}
});
