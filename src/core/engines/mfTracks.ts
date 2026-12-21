export interface MfTrack {
  pluginId: string
  platform: string
  song: Record<string, unknown>
}
export interface MfPlatform { id: string, label: string }
export const mfKey = (id: string) => 'mf:' + id
export const isMfKey = (id: string) => id.startsWith('mf:')
export const pluginId = (key: string) => key.slice(3)
// MF uses four named qualities. Missing quality metadata is common on older plugins.
const tiers = [['super', 'flac24bit'], ['high', 'flac'], ['standard', '320k'], ['low', '128k']] as const
export const mfQualities = (song: Record<string, unknown>): LX.Quality[] => {
  const raw = song.qualities ?? song.qualitys ?? song.supportedQualities
  const keys = Array.isArray(raw)
    ? raw.map(entry => typeof entry === 'string' ? entry : entry?.type ?? entry?.quality)
    : raw && typeof raw === 'object' ? Object.entries(raw).filter(([, v]) => v !== false && v != null).map(([k]) => k) : []
  return tiers.filter(([key, q]) => !keys.length || keys.includes(key) || keys.includes(q)).map(([, q]) => q)
}

const textField = (v: unknown) => typeof v === 'string' || typeof v === 'number' ? String(v) : ''
const tierSize = (song: Record<string, unknown>, type: LX.Quality) => {
  const qualities = song.qualities ?? song.qualitys
  const key = tiers.find(([, tier]) => tier === type)?.[0]
  if (!key || !qualities || typeof qualities !== 'object') return null
  const records = qualities as Record<string, unknown>
  const entry: unknown = Array.isArray(qualities)
    ? qualities.find(item => {
      const tier: unknown = item?.type ?? item?.quality
      return tier === key || tier === type
    })
    : records[key] ?? records[type]
  if (!entry || typeof entry !== 'object') return null
  const info = entry as Record<string, unknown>
  const size = textField(info.size ?? info.fileSize)
  return size && size.length <= 32 ? size : null
}
export function mapMfTrack(row: Record<string, unknown>, plugin: string, platform: string, source: string): LX.Music.MusicInfoOnline | null {
  const id = textField(row.id)
  const title = textField(row.title || row.name)
  if (!id || !title) return null
  const singer = Array.isArray(row.artist) ? row.artist.map(a => textField(a?.name ?? a)).filter(Boolean).join('、') : textField(row.artist || row.singer)
  const album = row.album && typeof row.album === 'object' ? row.album as Record<string, unknown> : null
  const seconds = Math.max(0, Math.floor(Number(row.duration) || 0))
  const interval = seconds ? String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0') : null
  // Keep plugin identity independent of LX IDs, including when two plugins use the same media ID.
  const identity: MfTrack = { pluginId: plugin, platform, song: row }
  const qualitys = mfQualities(row).map(type => ({ type, size: tierSize(row, type), hash: textField(row.hash) || id }))
  const base = {
    id: 'mf:' + plugin + ':' + id,
    name: title,
    singer,
    interval,
    meta: {
      songId: id,
      albumName: textField(album?.name || album?.title || row.album),
      albumId: textField(album?.id || row.albumId),
      picUrl: textField(row.artwork || row.picUrl) || null,
      qualitys,
      _qualitys: Object.fromEntries(qualitys.map(q => [q.type, q])),
      mf: identity,
    },
  }
  switch (source) {
    case 'kg': return { ...base, source, meta: { ...base.meta, hash: textField(row.hash) || id } }
    case 'tx': return { ...base, source, meta: { ...base.meta, strMediaMid: textField(row.strMediaMid) || id } }
    case 'mg': return { ...base, source, meta: { ...base.meta, copyrightId: textField(row.copyrightId) || id } }
    case 'kw': return { ...base, source }
    default: return { ...base, source: 'wy' }
  }
}
