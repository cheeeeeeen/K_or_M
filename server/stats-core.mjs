// 纯统计原语。此文件会被 Vite 打进浏览器包，因此必须保持零 import——
// 尤其不得引入任何 node: 内置模块。

// 从 server/core.mjs 原样搬入，行为未改动。
// 口径：星级各档与 unrated 的分母是全部 Keep；average / median 只计已评分的 Keep。
export function statistics(records) {
  const keep=records.filter(r=>r.decision==='K');
  const scores=keep.filter(r=>r.rating!==null).map(r=>r.rating).sort((a,b)=>a-b);
  const stars=Array.from({length:5},(_,i)=>keep.filter(r=>r.rating===i+1).length);
  return {total:records.length,keep:keep.length,mulligan:records.length-keep.length,stars,
    unrated:keep.length-scores.length,rated:scores.length,
    average:scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:null,
    median:scores.length?(scores[Math.floor((scores.length-1)/2)]+scores[Math.floor(scores.length/2)])/2:null};
}
