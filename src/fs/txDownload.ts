import { requestTrackInfo } from '@/utils/musicSdk/tx/musicInfo'
import { txQualities } from '@/utils/musicSdk/tx/qualities'
import { listedSize } from './downloadSizes'

type Song = LX.Music.MusicInfoOnline
const standard: LX.Quality[] = ['128k', '320k', 'flac']
const refreshed = new WeakSet<Song>()

// Old playlists can contain only the premium files. Use the same public detail
// endpoint as lyrics, never a title search (different releases can share a name).
export function requestDownloadDetails(song: Song) {
  if (song.source !== 'tx' || song.meta.mf) return
  const { songId, strMediaMid } = song.meta
  if (typeof songId !== 'string' || !/^[a-zA-Z0-9]{14}$/.test(songId)) return
  // Older lists often have all three standard sizes but omit the HD file.
  if (refreshed.has(song) || (strMediaMid && standard.every(tier => listedSize(song, tier)) &&
    listedSize(song, 'flac24bit') && listedSize(song, 'hires'))) return
  const { promise, cancel } = requestTrackInfo(songId, 4500)
  return {
    cancel,
    promise: promise.then((track): Song => {
      if (track?.mid !== songId || (song.meta.id && String(track.id) !== String(song.meta.id)) || !track.file) return song
      const { types, _types }: { types: LX.Music.MusicQualityType[], _types: LX.Music._MusicQualityType } = txQualities(track.file)
      const qualitys = [...(song.meta.qualitys ?? []).filter(q => !_types[q.type]), ...types]
      const result = { ...song, meta: {
        ...song.meta, qualitys, _qualitys: { ...song.meta._qualitys, ..._types },
        strMediaMid: track.file.media_mid || strMediaMid,
        id: song.meta.id ?? track.id,
      } }
      refreshed.add(result)
      return result
    }).catch(() => song),
  }
}
