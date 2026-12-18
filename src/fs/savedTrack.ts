import type { Task } from './downloadQueue'

/** Keep the original stored URI, including the document provider and grant. */
export const toSavedTrack = (task: Task): LX.Music.MusicInfoLocal | null => {
  const { song, audio, uri, format } = task
  if (task.state !== 'done' && task.state !== 'partial') return null
  let file = uri || audio || ''
  if (!uri && /^Music\/FS Music\/[^/]+$/.test(file)) file = '/storage/emulated/0/' + file
  if (!/^(?:file:\/\/|content:\/\/|\/)/i.test(file)) return null
  return {
    id: file, name: song.name, singer: song.singer, source: 'local', interval: song.interval,
    meta: { songId: file, filePath: file, ext: format || audio?.split('.').pop() || '',
      albumName: song.meta.albumName || '', picUrl: song.meta.picUrl || '' },
  }
}
