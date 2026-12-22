import { userIdentity } from './users.mjs';
import { parseOpponents,encodeOpponents,opponentSet,decodeOpponents } from './opponents.mjs';
import http from 'node:http';
import { mkdir,readFile } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeDeck,decodeDeck,parseDeck,draw,drawScenario } from './core.mjs';
import { openStore } from './store.mjs';
import { cardResolver } from './cards.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const data=resolve(process.env.DATA_DIR||resolve(root,'data'));await mkdir(data,{recursive:true});
const store=openStore(resolve(data,'k-or-m.sqlite')),resolveCard=cardResolver(store.db);
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
async function body(req){
 if(!req.headers['content-type']?.startsWith('application/json'))throw Error('需要 application/json');
 let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>20*1024*1024)throw Error('请求不能超过 20 MB');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString());
}
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='POST'){
   if(req.headers.origin&&![req.headers.host,'localhost:5173','127.0.0.1:5173'].includes(new URL(req.headers.origin).host)){json(res,403,{error:'不允许的请求来源'});return;}
   const input=await body(req);
   if(url.pathname==='/api/my-decks'){const user=userIdentity(input.userName);json(res,200,store.userDecks(user.userId));return;}
   if(url.pathname==='/api/my-deck-stats'){const user=userIdentity(input.userName);json(res,200,store.userDeckStats(user.userId,input.deckId));return;}
   if(url.pathname==='/api/users'){json(res,200,store.registerUser(input.userName));return;}
   if(url.pathname==='/api/decks'){
    if(input.id){const cards=decodeDeck(input.id);store.remember(input.id);json(res,200,{id:input.id,cards});return;}
    const cards=parseDeck(input.text),resolved=[];
    for(const [name,n]of cards)resolved.push([(await resolveCard(name)).name,n]);
    const id=encodeDeck(resolved);store.remember(id);json(res,200,{id,cards:decodeDeck(id)});return;
   }
   if(url.pathname==='/api/opponents'){
    const id=input.id ?? encodeOpponents(parseOpponents(input.text));
    json(res,200,opponentSet(id));return;
   }
   if(url.pathname==='/api/hand'){
    const opponentSetId=input.opponentSetId??null;
    if(opponentSetId!==null)decodeOpponents(opponentSetId);
    const hand=draw(input.deckId,input.seed,input.index),scenario=drawScenario(input.deckId,input.seed,input.index),metadata={},warnings=[];
    for(const name of new Set(hand)){try{metadata[name]=await resolveCard(name);}catch(e){warnings.push(e.message);}}
    const answers=input.userName?store.answers(userIdentity(input.userName).userId,input.deckId,input.seed,input.index,opponentSetId):[];
    json(res,200,{hand,scenario,metadata,warnings,answers});return;
   }
   if(url.pathname==='/api/decisions'){
    const user=userIdentity(input.userName),records=store.save(input);
    json(res,200,{records,stats:store.sceneStats(records[0].deckId,records[0].hand,user.userId,records[0].scenario,records)});
    return;
   }
   if(url.pathname==='/api/import'){json(res,200,store.import(input.text));return;}
  }
  if(req.method==='GET'&&url.pathname==='/api/users'){json(res,200,store.users());return;}
  if(req.method==='GET'&&url.pathname==='/api/history'){json(res,200,store.history(url.searchParams.get('userId'),Number(url.searchParams.get('offset')||0)));return;}
  if(req.method==='GET'&&url.pathname==='/api/export'){const exported=store.export(url.searchParams.get('userId'));res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Content-Disposition':'attachment; filename="k-or-m.jsonl"','Cache-Control':'no-store'});res.end(exported);return;}
  if(req.method==='GET'&&url.pathname==='/api/health'){json(res,200,{ok:true});return;}
  if(url.pathname.startsWith('/api/')){json(res,404,{error:'接口不存在'});return;}
  if(req.method!=='GET'){json(res,405,{error:'不支持的方法'});return;}
  const base=resolve(root,'dist'),path=resolve(base,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!path.startsWith(base+sep)){json(res,403,{error:'路径无效'});return;}
  try{const content=await readFile(path);res.writeHead(200,{'Content-Type':({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[extname(path)]||'application/octet-stream')});res.end(content);}catch{json(res,404,{error:'页面不存在，请先 npm run build'});}
 }catch(e){console.error(e.message);json(res,400,{error:e.message||'请求失败'});}
});
server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log(`K or M: http://${process.env.HOST||'127.0.0.1'}:${process.env.PORT||3000}`));

// Give an in-flight decision time to finish before systemd restarts the process.
let shuttingDown=false;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{
 if(shuttingDown)return;shuttingDown=true;
 server.close(()=>{store.db.close();process.exit(0);});
 setTimeout(()=>process.exit(1),25000).unref();
});
