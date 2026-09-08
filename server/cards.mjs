import { normalize } from './core.mjs';
const key=s=>normalize(s).toLowerCase();
export function selectCard(items,name) {
  const matches=items.filter(c=>[c.name,c.face_name,c.zhs_name,c.zhs_face_name,c.atomic_official_name,c.full_official_name,c.atomic_translated_name,c.full_translated_name,...(c.former_names||[])].some(n=>typeof n==='string'&&key(n)===key(name)));
  const unique=new Map(matches.map(c=>[c.oracle_id||c.name,c]));
  if(unique.size!==1)throw Error(unique.size?`“${name}”匹配多个卡牌，请使用完整英文牌名`:`未精确找到“${name}”，请检查牌名`);
  const c=[...unique.values()][0];
  return {name:c.name,translatedName:c.full_official_name||c.atomic_official_name||c.zhs_name||c.atomic_translated_name||'',images:[c,...(c.other_faces||[])].map(f=>f.zhs_image_uris?.normal||f.image_uris?.normal).filter(u=>typeof u==='string'&&u.startsWith('https://')),oracleId:c.oracle_id};
}
export function cardResolver(db,fetcher=fetch) {
  const pending=new Map();
  return async function resolve(name) {
    const k=key(name),cached=db.prepare('SELECT json FROM cards WHERE name=?').get(k);
    if(cached)return JSON.parse(cached.json);
    if(pending.has(k))return pending.get(k);
    const task=(async()=>{
      const items=[];
      for(let page=1;page<=20;page++) {
        const url=new URL('https://mtgch.com/api/v1/result');
        url.search=new URLSearchParams({q:name,unique:'oracle_id',view:'0',page_size:'100',page:String(page),priority_chinese:'true',include_fav:'false'}).toString();
        const response=await fetcher(url,{signal:AbortSignal.timeout(20000)});
        if(!response.ok)throw Error(`MTGCH 查询失败（${response.status}），请稍后重试`);
        const data=await response.json();
        if(!Array.isArray(data.items))throw Error('MTGCH 返回格式异常');
        items.push(...data.items);
        if(page>=(data.total_pages||1))break;
        if(page===20)throw Error(`“${name}”结果过多，请使用完整牌名`);
      }
      const card=selectCard(items,name),insert=db.prepare('INSERT OR REPLACE INTO cards VALUES (?,?)');
      insert.run(k,JSON.stringify(card));insert.run(key(card.name),JSON.stringify(card));return card;
    })();
    pending.set(k,task);try{return await task;}finally{pending.delete(k);}
  };
}
