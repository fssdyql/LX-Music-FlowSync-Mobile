export interface PlayHistoryRecord {
  recordId: string
  musicId: string
  name: string
  singer: string
  source: string
  startedAt: number
  endedAt: number
  durationMs: number
}

function isRecord(item: unknown): item is PlayHistoryRecord {
  if (item === null || typeof item !== 'object') return false
  const record = item as Record<string, unknown>
  return ['recordId', 'musicId', 'name', 'singer', 'source'].every(k => typeof record[k] === 'string') &&
    !!record.recordId && ['startedAt', 'endedAt', 'durationMs'].every(k => typeof record[k] === 'number' && Number.isFinite(record[k]) && Number(record[k]) >= 0)
}

export function parseHistory(json: string): PlayHistoryRecord[] {
  const data = JSON.parse(json)
  if (data?.type !== 'lx-play-history' || data.version !== 1 || !Array.isArray(data.records) || !data.records.every(isRecord)) throw new Error('Invalid lx-play-history v1')
  return data.records
}
export const serializeHistory = (records: PlayHistoryRecord[]) => JSON.stringify({ type: 'lx-play-history', version: 1, records }, null, 2)
export function combineHistory(current: PlayHistoryRecord[], incoming: PlayHistoryRecord[]) {
  const records = new Map<string, PlayHistoryRecord>()
  for (const item of [...current, ...incoming]) {
    const prev = records.get(item.recordId)
    if (!prev || item.durationMs > prev.durationMs) records.set(item.recordId, item)
  }
  return [...records.values()].sort((a, b) => b.startedAt - a.startedAt)
}
