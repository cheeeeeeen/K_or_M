import './style.css';
import opponentSample from '../examples/scg-dallas-metagame.txt?raw';
type OpponentSet={id:string;entries:[string,number][];total:number};
type Opponent={algorithm:string;setId:string;type:string};
type Card={name:string;translatedName:string;images:string[]};
type Deck={id:string;cards:[string,number][]};
type Stats={total:number;keep:number;mulligan:number;stars:number[];unrated:number;rated:number;average:number|null;median:number|null};
const sample=`4 Earthbender Ascension
1 Demolition Field
4 Esper Origins
4 Escape Tunnel
4 Icetill Explorer
14 Forest
4 Llanowar Elves
1 Keen-Eyed Curator
4 Mightform Harmonizer
1 Lumbering Worldwagon
2 Meltstrider's Resolve
2 Sapling Nursery
1 Surrak, Elusive Hunter
1 Snakeskin Veil
2 Shared Roots
4 Sazh's Chocobo
3 Ba Sing Se
4 Fabled Passage`;
const esc=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
let userId='',userName='';
let viewedUser='',historyOffset=0,myDeckId='';
let deck:Deck|null=null,hand:string[]=[],metadata:Record<string,Card>={},seed='default',index='1',mode=localStorage.getItem('km-mode')||'image',keep=false,saved=false,busy=false,stats:Stats|null=null;
let scenario:{algorithm:string;onPlay:boolean}|null=null;
let opponents:OpponentSet|null=null,opponent:Opponent|null=null;
const app=document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML=`<header><a class="brand" href="/">K<span>/</span>M <small>OPENING HAND LAB</small></a><a class="button" href="/analytics.html">分析控制台 ↗</a><span class="local"><i></i> 测试数据集</span></header>
<main><section class="panel identity-panel"><div><h2>测试者身份</h2><p class="muted small">输入自定义用户 ID 后开始记录。同一 ID 跨设备共用数据，区分大小写；无需密码。</p></div><form id="identity-form"><label for="user-name">用户 ID</label><input id="user-name" maxlength="40" placeholder="例如 张三 或 tester-01" autocomplete="username"><button class="primary" type="submit">使用此 ID</button></form><span class="tag" id="current-user">尚未设置用户 ID</span></section><section class="heading"><div><p class="eyebrow">万智牌 · 起手决策实验室</p><h1>这一手，<em>留不留？</em></h1><p class="muted">七张牌，一个决定。记录直觉，与其他牌手的选择相遇。</p></div><span class="edition">DEMO / 01</span></section>
<div class="layout"><aside><section class="panel"><div class="section-title"><h2>你的套牌</h2><span class="tag" id="deck-count">未导入</span></div><p class="muted small">每行「数量 牌名」，至少 60 张。</p><textarea id="deck-text" aria-label="套牌文本" spellcheck="false" placeholder="4 Llanowar Elves&#10;56 Forest"></textarea><div class="row"><button id="sample" class="quiet">填入示例</button><button id="load" class="primary">导入套牌 ↗</button></div><details><summary>使用套牌标识</summary><textarea id="deck-code" aria-label="套牌标识" placeholder="km1.…"></textarea><div class="row"><button id="decode">载入标识</button><button id="copy-deck">复制当前标识</button></div></details><div id="deck-list"></div></section>
<section class="panel opponents-panel"><div class="section-title"><h2>对手集合</h2><span class="tag" id="opponent-count">未启用</span></div><p class="muted small">每行「套牌类型 占比」，例如 Izzet Prowess 10.20%。也支持小数 0.1020。忽略 Other/Others 后自动归一化。</p><textarea id="opponents-text" aria-label="对手集合文本" placeholder="Izzet Prowess 10.20%&#10;Esper Blink 7.10%&#10;Other 82.70%" spellcheck="false"></textarea><div class="row"><button id="opponents-sample" class="quiet">填入截图示例</button><button id="opponents-apply" class="primary">应用集合</button></div><details><summary>使用对手集合标识</summary><textarea id="opponents-code" aria-label="对手集合标识" placeholder="kmo1.…"></textarea><div class="row"><button id="opponents-decode">载入标识</button><button id="opponents-copy">复制标识</button></div></details><div id="opponents-list"></div><button id="opponents-clear" class="quiet">不指定对手集合</button></section>
<section class="panel data-panel"><p class="eyebrow">YOUR LOCAL COLLECTION</p><h2>让每次决定都有迹可循</h2><p class="muted small">决定保存在部署服务器的 SQLite 中，按用户 ID 归档。</p><div class="row"><a class="button" href="/api/export" download>导出 JSONL ↓</a><button id="import-file">导入数据 ↑</button></div><input type="file" id="file" accept=".jsonl,.ndjson,.json" hidden><p class="muted small">测试期间未设鉴权。请使用各自约定的 ID；旧匿名记录仍可查看和导出。</p></section></aside>
<section class="workspace"><div class="panel trainer"><div class="section-title"><div><p class="eyebrow">THE OPENING SEVEN</p><h2>起手实验台</h2></div><div class="segmented"><button id="image-mode">图片</button><button id="text-mode">文字</button></div></div><form id="jump" class="controls"><label>会话种子<input id="seed" value="default" maxlength="200"></label><label class="index-field">起手编号<input id="index" value="1" inputmode="numeric" pattern="[1-9][0-9]{0,29}"></label><button type="submit">重现起手 ↗</button></form><div id="turn-order" class="turn-order" aria-live="polite" hidden></div><div id="opponent" class="opponent-info" aria-live="polite" hidden></div><div id="hand"></div><div id="decision"></div></div><section class="panel" id="stats"></section><section class="panel my-stats-panel"><div class="section-title"><div><p class="eyebrow">MY DECK DECISIONS</p><h2>我的套牌统计</h2></div><button id="refresh-my-stats">刷新统计</button></div><label class="muted small" for="my-deck">选择我记录过的套牌</label><select id="my-deck"><option value="">尚未选择套牌</option></select><div id="my-deck-summary"><p class="muted">请先设置用户 ID。</p></div></section><section class="panel history-panel"><div class="section-title"><h2>用户记录</h2><button id="refresh-users">刷新用户列表</button></div><div class="row"><select id="history-user" aria-label="查看用户记录"><option value="">请选择用户</option></select><a id="export-user" class="button" hidden>导出此用户 ↓</a></div><div id="history"><p class="muted small">可按用户查看记录，或导出其完整 JSONL 数据。</p></div><div class="row"><button id="history-prev" hidden>上一页</button><button id="history-next" hidden>下一页</button></div></section><p class="footnote">相同套牌 + 种子 + 编号 = 相同七张牌与先后手<br>卡牌资料与图片来自 <a href="https://mtgch.com" target="_blank" rel="noreferrer">MTGCH</a>，卡牌版权归 Wizards of the Coast 所有。</p></section></div></main><div id="notice" role="status" aria-live="polite" hidden></div>`;
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
function notice(message:string,error=false){el('notice').textContent=message;el('notice').className=error?'error':'';el('notice').hidden=false;}
async function api(path:string,data:unknown){const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await r.json();if(!r.ok)throw Error(result.error||'请求失败');return result;}
async function task(action:()=>Promise<void>){if(busy)return;busy=true;el('notice').hidden=true;document.body.classList.add('busy');document.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=true);try{await action();}catch(e){notice((e as Error).message,true);}finally{busy=false;document.body.classList.remove('busy');document.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=false);render();}}
function render(){
 el('current-user').textContent=userName?'当前用户：'+userName:'尚未设置用户 ID';
 el('opponent').hidden=!hand.length||!opponent;
 el('opponent').textContent=opponent?'对手 · '+opponent.type:'';
 el('opponent-count').textContent=opponents?opponents.entries.length+' 种类型':'未启用';
 el('opponents-list').innerHTML=opponents?`<details open><summary>当前集合 · 归一化占比</summary>${opponents.entries.map(([name,w])=>`<div class="deck-row"><span>${esc(name)}</span><b>${(w/opponents!.total*100).toFixed(2)}%</b></div>`).join('')}<p class="muted small">显示值四舍五入到 0.01%；抽选使用精确比例。</p></details>`:'';
 el('turn-order').hidden=!hand.length||!scenario;
 el('turn-order').textContent=scenario ? (scenario.onPlay ? '先手 · 你先行动' : '后手 · 对手先行动') : '';
 el('turn-order').dataset.order=scenario?.onPlay?'play':'draw';
 el('image-mode').classList.toggle('active',mode==='image');el('text-mode').classList.toggle('active',mode==='text');
 el('hand').className=hand.length?'cards '+mode:'empty';
 el('hand').innerHTML=hand.length?hand.map((name,i)=>{const c=metadata[name];return `<article class="card"><div class="card-art">${mode==='image'&&c?.images?.[0]?`<img src="${esc(c.images[0])}" alt="${esc(name)}" data-slot="${i}">`:''}<span class="fallback">${esc(name)}</span></div><div class="card-label"><span class="card-number">0${i+1}</span><div><strong>${esc(name)}</strong>${mode==='image'?`<small>${esc(c?.translatedName||'')}</small>`:''}</div></div>${mode==='image'&&c?.images.length>1?`<button class="flip quiet" data-flip="${i}">翻面 ↻</button>`:''}</article>`;}).join(''):`<div class="empty-cards"><span>K</span><span>/</span><span>M</span></div><h3>从一副套牌开始</h3><p>在左侧粘贴套牌，或填入示例。<br>每一手都可以通过种子与编号再次找到。</p>`;
 el('hand').querySelectorAll<HTMLImageElement>('img').forEach(img=>{img.onerror=()=>{img.hidden=true;};});
 el('hand').querySelectorAll<HTMLButtonElement>('[data-flip]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.flip),img=el('hand').querySelector<HTMLImageElement>(`img[data-slot="${i}"]`)!;const images=metadata[hand[i]].images;img.hidden=false;img.src=images[(images.indexOf(img.src)+1)%images.length];});
 el('decision').innerHTML=!hand.length?'':!userName?`<p class="muted">请先在页面顶部设置用户 ID，再记录这手牌的决定。</p>`:saved?`<div class="decision saved"><div><span class="saved-check">✓</span> 决定已保存 <small>相同手牌与场景重复提交会更新原记录</small></div><button id="next" class="primary">下一手 →</button></div>`:keep?`<div class="rating"><p>你选择了 Keep。这手牌值得几颗星？</p><div class="stars">${[1,2,3,4,5].map(n=>`<button data-rating="${n}" aria-label="${n} 星">${n} ★</button>`).join('')}</div><div class="row"><button id="back" class="quiet">返回选择</button><button id="skip">跳过评分并保存 →</button></div></div>`:`<div class="decision"><div><strong>相信你的判断。</strong><small>选择后揭晓其他人的统计</small></div><div class="row"><button id="keep" class="primary">Keep <span>留牌</span></button><button id="mulligan" class="mulligan">Mulligan <span>调度</span></button></div></div>`;
 if(el('keep'))el('keep').onclick=()=>{keep=true;render();};
 if(el('mulligan'))el('mulligan').onclick=()=>submit('M',null);
 if(el('back'))el('back').onclick=()=>{keep=false;render();};
 if(el('skip'))el('skip').onclick=()=>submit('K',null);
 document.querySelectorAll<HTMLButtonElement>('[data-rating]').forEach(b=>b.onclick=()=>submit('K',Number(b.dataset.rating)));
 if(el('next'))el('next').onclick=()=>task(()=>loadHand(seed,(BigInt(index)+1n).toString()));
 el('stats').innerHTML=!stats?`<p class="eyebrow">COMMUNITY PERSPECTIVE</p><h2>先做决定，再看答案</h2><p class="muted">提交后，这里将展示其他参与者的留牌、调度与评分分布。</p>`:renderStats(stats);
 if(deck){el('deck-count').textContent=deck.cards.reduce((n,c)=>n+c[1],0)+' 张';el('deck-list').innerHTML=`<details><summary>${deck.cards.length} 种卡牌 · 查看已导入列表</summary>${deck.cards.map(([n,c])=>`<div class="deck-row"><span>${esc(n)}</span><b>${c}</b></div>`).join('')}</details>`;}
}
function renderStats(s:Stats){const pct=(n:number,d:number)=>d?(n/d*100).toFixed(1)+'%':'—';return `<div class="section-title"><div><p class="eyebrow">COMMUNITY PERSPECTIVE</p><h2>其他牌手怎么选？</h2></div><span class="tag">${s.total} 位参与者</span></div>${!s.total?'<p class="muted">还没有其他人评价这手牌。你的决定已保存；导入朋友的数据后，再次提交即可查看更新。</p>':`<div class="km-numbers"><div><small>KEEP</small><strong>${pct(s.keep,s.total)}</strong><span>${s.keep} 人留牌</span></div><div><small>MULLIGAN</small><strong>${pct(s.mulligan,s.total)}</strong><span>${s.mulligan} 人调度</span></div></div><div class="bar"><i style="width:${s.keep/s.total*100}%"></i></div>`}<div class="ratings-grid"><div><h3>Keep 评分分布</h3>${[5,4,3,2,1,0].map(n=>{const count=n?s.stars[n-1]:s.unrated;return `<div class="rating-row"><span>${n?n+' 星':'未评分'}</span><progress max="${s.keep||1}" value="${count}"></progress><span>${pct(count,s.keep)} <small>(${count})</small></span></div>`;}).join('')}</div><div class="averages"><div><small>平均分</small><strong>${s.average===null?'—':s.average.toFixed(2)}</strong></div><div><small>中位数</small><strong>${s.median??'—'}</strong></div><p>${s.rated} 份有效评分</p></div></div><p class="muted small">星级占比以全部 Keep 为分母；均分与中位数仅包含已评分 Keep。仅统计相同先后手、对手集合与对手类型的决定，排除当前参与者。</p>`;}
async function loadHand(nextSeed:string,nextIndex:string,nextOpponents:OpponentSet|null=opponents){notice('正在生成起手并读取卡牌…');const result=await api('hand',{deckId:deck!.id,seed:nextSeed,index:nextIndex,opponentSetId:nextOpponents?.id??null});seed=nextSeed;index=nextIndex;hand=result.hand;scenario=result.scenario;opponent=result.opponent;opponents=nextOpponents;metadata=result.metadata;keep=false;saved=false;stats=null;el<HTMLInputElement>('seed').value=seed;el<HTMLInputElement>('index').value=index;localStorage.setItem('km-session',JSON.stringify({deck,seed,index,opponentSetId:opponents?.id??null}));el('notice').hidden=true;if(result.warnings.length)notice('部分卡图不可用，已保留文字展示：'+result.warnings.join('；'),true);}
async function loadDeck(input:unknown){notice('正在向 MTGCH 校验牌名，首次导入可能需要一些时间…');const result=await api('decks',input);deck=result;hand=[];stats=null;keep=false;saved=false;await loadHand('default','1');}
function submit(decision:'K'|'M',rating:number|null){void task(async()=>{const result=await api('decisions',{deckId:deck!.id,seed,index,userId,userName,decision,rating,opponentSetId:opponents?.id??null});stats=result.stats;saved=true;myDeckId=deck!.id;try{await refreshMyDecks();}catch{notice('决定已保存，但个人统计刷新失败，请点击刷新统计重试。',true);}});}
async function getApi(path:string){const r=await fetch('/api/'+path);const result=await r.json();if(!r.ok)throw Error(result.error||'请求失败');return result;}
async function copyCode(text:string,id:string){
 if(navigator.clipboard){try{await navigator.clipboard.writeText(text);return;}catch{}}
 const field=el<HTMLTextAreaElement>(id);field.value=text;const details=field.closest('details');if(details)details.open=true;field.focus();field.select();
 if(!document.execCommand('copy'))throw Error('已选中标识，请按 Ctrl+C 或长按复制');
}
async function refreshMyDecks(){
 if(!userName){el('my-deck-summary').textContent='请先设置用户 ID。';el('my-deck').innerHTML='<option value="">尚未选择套牌</option>';return;}
 const decks:{deckId:string;shortId:string;totalCards:number;summary:string;recordCount:number}[]=await api('my-decks',{userName});
 if(!decks.some(d=>d.deckId===myDeckId))myDeckId=decks[0]?.deckId||'';
 el('my-deck').innerHTML='<option value="">请选择我的套牌</option>'+decks.map(d=>`<option value="${esc(d.deckId)}">${esc(d.shortId)} · ${d.totalCards} 张 · ${d.recordCount} 条 · ${esc(d.summary)}</option>`).join('');
 el<HTMLSelectElement>('my-deck').value=myDeckId;
 if(myDeckId)await loadMyDeckStats();
 else el('my-deck-summary').innerHTML='<p class="muted">这个用户还没有套牌决定。提交第一条记录后，套牌会自动出现在这里。</p>';
}
async function loadMyDeckStats(){
 if(!myDeckId){el('my-deck-summary').textContent='请选择要查看的套牌。';return;}
 const s:Stats&{cards:[string,number][]}=await api('my-deck-stats',{userName,deckId:myDeckId});
 const pct=(n:number,total:number)=>total?(n/total*100).toFixed(1)+'%':'—';
 el('my-deck-summary').innerHTML=`<p class="muted small">用户：${esc(userName)} · <b data-own-total>${s.total}</b> 条决定 · 汇总此套牌的全部起手与场景</p>
 <div class="km-numbers"><div><small>KEEP</small><strong data-own-keep>${pct(s.keep,s.total)}</strong><span>${s.keep} 次留牌</span></div><div><small>MULLIGAN</small><strong data-own-mulligan>${pct(s.mulligan,s.total)}</strong><span>${s.mulligan} 次调度</span></div></div>
 <div class="bar"><i style="width:${s.total?s.keep/s.total*100:0}%"></i></div>
 <div class="ratings-grid"><div><h3>我的 Keep 评分分布</h3>${[5,4,3,2,1,0].map(n=>{const count=n?s.stars[n-1]:s.unrated;return `<div class="rating-row"><span>${n?n+' 星':'未评分'}</span><progress max="${s.keep||1}" value="${count}"></progress><span>${pct(count,s.keep)} <small>(${count})</small></span></div>`;}).join('')}</div>
 <div class="averages"><div><small>平均分</small><strong data-own-average>${s.average===null?'—':s.average.toFixed(2)}</strong></div><div><small>中位数</small><strong data-own-median>${s.median??'—'}</strong></div><p>${s.rated} 份有效评分</p></div></div>
 <p class="muted small">K/M 以全部决定为分母；星级与未评分占比以全部 Keep 为分母。均分、中位数只计算已评分 Keep。同一手牌与场景重复提交只保留最新决定。</p>
 <details><summary>查看选中套牌（${s.cards.reduce((n,c)=>n+c[1],0)} 张）</summary>${s.cards.map(([name,n])=>`<div class="deck-row"><span>${esc(name)}</span><b>${n}</b></div>`).join('')}<code>${esc(myDeckId)}</code></details>`;
}
el('my-deck').onchange=()=>task(async()=>{myDeckId=el<HTMLSelectElement>('my-deck').value;await loadMyDeckStats();});
el('refresh-my-stats').onclick=()=>task(()=>refreshMyDecks());
async function refreshPeople(){
 const users: {userId:string;userName:string|null;count:number}[]=await getApi('users');
 el('history-user').innerHTML='<option value="">请选择用户</option>'+users.map(u=>`<option value="${esc(u.userId)}">${esc(u.userName||'旧匿名 '+u.userId)}（${u.count} 条）</option>`).join('');
 el<HTMLSelectElement>('history-user').value=viewedUser;
 if(viewedUser)await loadHistory();
}
async function loadHistory(){
 if(!viewedUser){el('history').textContent='请选择用户';el('export-user').hidden=true;el('history-prev').hidden=true;el('history-next').hidden=true;return;}
 const data=await getApi('history?'+new URLSearchParams({userId:viewedUser,offset:String(historyOffset)}));
 el<HTMLAnchorElement>('export-user').href='/api/export?userId='+encodeURIComponent(viewedUser);el('export-user').hidden=false;
 el('history').innerHTML=`<p class="muted small">共 ${data.total} 条决定 · 每页 50 条 · 同一手牌与场景保留最新决定</p>`+data.records.map((r:{index:string;seed:string;decision:string;rating:number|null;updatedAt:string;hand:string[];scenario:{onPlay:boolean}|null;opponent?:Opponent;deckId:string})=>`<details class="history-record"><summary>第 ${esc(r.index)} 手 · ${esc(r.decision)} · ${r.rating===null?'未评分':r.rating+' 星'} · ${r.scenario?(r.scenario.onPlay?'先手':'后手'):'未记录先后手'}</summary><p>种子：${esc(r.seed)} · 对手：${esc(r.opponent?.type||'未指定')}</p><p>${r.hand.map(esc).join(' / ')}</p><small>${esc(r.updatedAt)}</small><details><summary>套牌标识</summary><code>${esc(r.deckId)}</code></details></details>`).join('');
 el('history-prev').hidden=historyOffset===0;el('history-next').hidden=historyOffset+50>=data.total;
}
el('identity-form').onsubmit=e=>{e.preventDefault();void task(async()=>{
 const identity=await api('users',{userName:el<HTMLInputElement>('user-name').value});
 userId=identity.userId;userName=identity.userName;localStorage.setItem('km-user-name',userName);
 el<HTMLInputElement>('user-name').value=userName;keep=false;saved=false;stats=null;viewedUser=userId;historyOffset=0;
 myDeckId='';await refreshMyDecks();await refreshPeople();notice('已切换到用户 '+userName+'；后续决定将记录在此 ID 下。');
});};
el('refresh-users').onclick=()=>task(()=>refreshPeople());
el('history-user').onchange=()=>task(async()=>{viewedUser=el<HTMLSelectElement>('history-user').value;historyOffset=0;await loadHistory();});
el('history-prev').onclick=()=>task(async()=>{historyOffset=Math.max(0,historyOffset-50);await loadHistory();});
el('history-next').onclick=()=>task(async()=>{historyOffset+=50;await loadHistory();});
async function setOpponents(next:OpponentSet|null){
 if(deck)await loadHand(seed,index,next);
 else {opponents=next;opponent=null;}
 localStorage.setItem('km-opponents',JSON.stringify(next?.id??null));
}
el('opponents-sample').onclick=()=>{el<HTMLTextAreaElement>('opponents-text').value=opponentSample;};
el('opponents-apply').onclick=()=>task(async()=>{const text=el<HTMLTextAreaElement>('opponents-text').value.trim();await setOpponents(text?await api('opponents',{text}):null);});
el('opponents-decode').onclick=()=>task(async()=>{await setOpponents(await api('opponents',{id:el<HTMLTextAreaElement>('opponents-code').value.trim()}));});
el('opponents-copy').onclick=()=>task(async()=>{if(!opponents)throw Error('请先应用对手集合');el<HTMLTextAreaElement>('opponents-code').value=opponents.id;await copyCode(opponents.id,'opponents-code');notice('已复制对手集合标识；复现时同时提供套牌标识、种子和编号。');});
el('opponents-clear').onclick=()=>task(()=>setOpponents(null));
el('sample').onclick=()=>{el<HTMLTextAreaElement>('deck-text').value=sample;};
el('load').onclick=()=>task(()=>loadDeck({text:el<HTMLTextAreaElement>('deck-text').value}));
el('decode').onclick=()=>task(()=>loadDeck({id:el<HTMLTextAreaElement>('deck-code').value.trim()}));
el('copy-deck').onclick=()=>task(async()=>{if(!deck)throw Error('请先导入套牌');el<HTMLTextAreaElement>('deck-code').value=deck.id;await copyCode(deck.id,'deck-code');notice('已复制可逆套牌标识。分享时请同时提供会话种子和起手编号。');});
el('jump').onsubmit=e=>{e.preventDefault();if(!deck){notice('请先导入套牌',true);return;}void task(()=>loadHand(el<HTMLInputElement>('seed').value,el<HTMLInputElement>('index').value));};
el('image-mode').onclick=()=>{mode='image';localStorage.setItem('km-mode',mode);render();};el('text-mode').onclick=()=>{mode='text';localStorage.setItem('km-mode',mode);render();};
el('import-file').onclick=()=>el('file').click();
el<HTMLInputElement>('file').onchange=e=>{const input=e.target as HTMLInputElement,file=input.files?.[0];if(file)void task(async()=>{if(file.size>20*1024*1024)throw Error('文件不能超过 20 MB');const r=await api('import',{text:await file.text()});notice(`新增 ${r.added} 条，跳过 ${r.skipped} 条重复记录，${r.conflicts.length} 条冲突（保留本地记录）。${r.conflicts.length?'冲突 ID：'+r.conflicts.join(', '):''}`);input.value='';await refreshMyDecks();});};
render();
const session=localStorage.getItem('km-session');
void task(async()=>{
 try{
  const savedName=localStorage.getItem('km-user-name');
  if(savedName){const identity=await api('users',{userName:savedName});userId=identity.userId;userName=identity.userName;el<HTMLInputElement>('user-name').value=userName;viewedUser=userId;}
  await refreshPeople();await refreshMyDecks();
  const s=session?JSON.parse(session):null;
  const setId=s?.opponentSetId??JSON.parse(localStorage.getItem('km-opponents')||'null');
  if(setId)opponents=await api('opponents',{id:setId});
  if(s){deck=s.deck;await loadHand(s.seed,s.index);}
 }catch(e){deck=null;hand=[];opponents=null;localStorage.removeItem('km-session');localStorage.removeItem('km-opponents');throw e;}
});
