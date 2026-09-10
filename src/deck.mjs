// km1. / kmo1. 标识的前端解码。只使用 atob 与 TextDecoder——Node 16+ 与所有
// 目标浏览器都提供这两个全局，所以本模块可以被 node --test 直接测试。
//
// 与 server/core.mjs 的 decodeDeck 有意不同：这里不做「重新编码必须逐字节相等」
// 的规范性校验。那需要与服务端完全一致的 JSON.stringify 行为，收益不抵风险；
// 分析页只是显示套牌内容，解析失败降级为「无法解析的套牌」即可。

export function decodeKm(id, prefix) {
  if (typeof id !== 'string' || !id.startsWith(prefix)) throw Error('标识前缀不匹配');
  const b64 = id.slice(prefix.length).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  const data = JSON.parse(new TextDecoder().decode(bytes));
  // 用可选链防住 payload 为 null 的情形——服务端同位置会抛未本地化的 TypeError。
  if (data?.v !== 1) throw Error('标识不是 v1 编码');
  return data;
}

export function deckCards(id) {
  const d = decodeKm(id, 'km1.');
  if (!Array.isArray(d.cards)) throw Error('套牌标识缺少卡牌列表');
  return d.cards;
}

export function opponentEntries(id) {
  const d = decodeKm(id, 'kmo1.');
  if (!Array.isArray(d.opponents)) throw Error('对手集合标识缺少类型列表');
  return d.opponents;
}

// 套牌摘要，用于筛选栏 chips 与展开视图。
export function deckSummary(id, topN = 3) {
  const cards = deckCards(id);
  const top = [...cards].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return {
    kinds: cards.length,
    total: cards.reduce((n, c) => n + c[1], 0),
    top: top.slice(0, topN).map(([name, n]) => `${name} ×${n}`),
  };
}

// FNV-1a 32 位，输出 8 位十六进制。把 deckId（约 700 字符）压成能进 URL hash 的短令牌。
// 选它而非 SHA-256 是因为生产部署是纯 HTTP，crypto.subtle 不可用。
// 该令牌只用于 URL，不在界面显示，与 server/store.mjs:59 的 sha256 短标识没有关系。
// 输入假定为 ASCII——km1. / kmo1. 标识都是 base64url。
export function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
