import { localUri } from '@/fs/mediaPath'
import { existsFile } from './fs'


export const getLocalFilePath = async(musicInfo: LX.Music.MusicInfoLocal): Promise<string> => {
  const path = musicInfo.meta.filePath || ''
  if (/^(?:file|content):\/\//i.test(path)) return localUri(path)
  // A scoped-storage URI isn't a filesystem path. For external files let the player report access failures.
  if (path.startsWith('/')) return localUri(path)
  if (path && await existsFile(path).catch(() => false)) return path
  return ''
}
