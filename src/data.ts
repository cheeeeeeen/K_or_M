import { mergeRecords } from '../server/stats-core.mjs';

export type Record_ = {
  v: number; id: string; userId: string; userName?: string;
  deckId: string; handKey: string; decision: 'K' | 'M'; rating: number | null;
  scenario: { algorithm: string; onPlay: boolean } | null;
  opponent?: { algorithm: string; setId: string; type: string };
  createdAt: string; updatedAt: string;
};

export type Source = { name: string; records: Record_[]; local: boolean };

export function parseJsonl(text: string): { records: Record_[]; skipped: number[] } {
  const records: Record_[] = [], skipped: number[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const r = JSON.parse(line);
      if (!r || typeof r.id !== 'string' || typeof r.deckId !== 'string' || !['K', 'M'].includes(r.decision)) throw Error('字段缺失');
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
