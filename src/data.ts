import { mergeRecords } from '../server/stats-core.mjs';

export type Record_ = {
  v: number; id: string; userId: string; userName?: string;
  deckId: string; handKey: string; decision: 'K' | 'M'; rating: number | null;
  scenario: { algorithm: string; onPlay: boolean } | null;
  opponent?: { algorithm: string; setId: string; type: string };
  createdAt: string; updatedAt: string;
};

export type Source = { name: string; records: Record_[]; local: boolean };

// 逐行跳过并报告行号，能读多少读多少——这与 server/store.mjs 的 import（`validate` 抛出即整批
// 拒绝）故意相反：那条路径写库，必须严格；这里是只读探索视图，读者更需要「读到了多少」而不是
// 「要么全有要么全无」。不要把这条差异当成 bug 修掉。
export function parseJsonl(text: string): { records: Record_[]; skipped: number[] } {
  const records: Record_[] = [], skipped: number[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const r = JSON.parse(line);
      if (!r || typeof r.id !== 'string' || typeof r.deckId !== 'string' || !['K', 'M'].includes(r.decision)) throw Error('字段缺失');
      // 拖入的文件不经服务端 validate()，rating 是唯一会被直接渲染的数值字段，在入口挡住非法
      // 值（渲染层的 esc() 是纵深防御的第二层，不是替代——见 renderDisagreements 的转义测试）。
      if (!(r.rating === null || r.rating === undefined || (Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5))) throw Error('评分无效');
      // userName 若存在必须是字符串——render.mjs 的 userLabel() 会对它调用 .startsWith()，
      // 非字符串会抛 TypeError；这发生在 analytics.ts 的 root.innerHTML 赋值之前，导致 DOM
      // 停在旧内容、事件未重新绑定，且此后每次 render 都再抛一次，只能刷新页面恢复（spec §8
      // 要求局部降级，绝不整页崩）。在入口挡住非法行，与上面的 rating 校验同样风格。
      if (!(r.userName === undefined || typeof r.userName === 'string')) throw Error('用户名无效');
      // 缺失的 rating 归一为 null（而不是拒收整行——缺 rating 的记录本身是合法的旧数据）。
      // server/stats-core.mjs 的 statistics() 用 `rating !== null` 判定「已评分」，
      // undefined 会被误判为已评分，导致 rated 虚高、unrated 偏低，average/median 变成 NaN。
      if (r.rating === undefined) r.rating = null;
      records.push(r);
    } catch { skipped.push(i + 1); }
  });
  return { records, skipped };
}

export async function loadServerRecords(): Promise<Record_[]> {
  const response = await fetch('/api/export');
  if (!response.ok) throw Error(`读取部署数据失败（${response.status}）`);
  return parseJsonl(await response.text()).records;
}

export const combine = (sources: Source[]): Record_[] => mergeRecords(sources.map(s => s.records));

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export async function readSourceFile(file: File): Promise<Source & { skipped: number[] }> {
  if (file.size > MAX_FILE_BYTES) throw Error(`${file.name} 超过 20 MB，无法读取`);
  const { records, skipped } = parseJsonl(await file.text());
  if (!records.length) throw Error(`${file.name} 里没有可用的决定记录`);
  return { name: file.name, records, local: true, skipped };
}
