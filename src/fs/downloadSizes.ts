import { NativeModules } from 'react-native'
import { davInstance } from '@/core/engines/webdavAuth'
import { sizeFormate } from '@/utils/common'

type Song = LX.Music.MusicInfoOnline
export type DownloadSizes = Partial<Record<LX.Quality, string | null>>
const native = NativeModules.FsDocuments as {
  downloadSize: (group: string, url: string) => Promise<number>
  cancelDownloadSizes: (group: string) => void
}
let nextGroup = 0

function formatSize(size: unknown) {
  if (typeof size === 'string') {
    const value = size.trim()
    const unit = /^(\d+(?:\.\d+)?)\s*([kmgt](?:i?b)?|b)$/i.exec(value)
    if (unit && Number(unit[1]) > 0) return value
    if (!/^\d+$/.test(value)) return
    size = Number(value)
  }
  if (typeof size === 'number' && Number.isSafeInteger(size) && size > 1) return sizeFormate(size)
}

export function listedSize(song: Song, tier: LX.Quality) {
  return formatSize(song.meta._qualitys?.[tier]?.size) ?? formatSize(song.meta.qualitys?.find(q => q.type === tier)?.size)
}

// Per-dialog only: neither media URLs nor their lifetime depend on the persistent download queue.
export function createSizeLookup(song: Song, update: (tier: LX.Quality, size: string | null) => void) {
  const group = 'download:' + ++nextGroup
  const requests = new Map<string, Promise<number>>()
  let active = true
  return {
    async lookup(tier: LX.Quality, url: string) {
      if (!active || listedSize(song, tier)) return
      let size: string | undefined
      try {
        // Private WebDAV resources must stay on the authenticated download path.
        if (davInstance(song.meta.mf, url)) return
        let pending = requests.get(url)
        if (!pending) {
          pending = native.downloadSize(group, url)
          requests.set(url, pending)
        }
        size = formatSize(await pending)
      } catch { /* Size is optional; a failed header request must not hide a playable tier. */ } finally {
        if (active) update(tier, size ?? null)
      }
    },
    cancel() {
      if (!active) return
      active = false
      if (requests.size) native.cancelDownloadSizes(group)
      requests.clear()
    },
  }
}
