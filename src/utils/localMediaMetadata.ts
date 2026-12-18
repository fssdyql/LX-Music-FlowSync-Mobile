import { temporaryDirectoryPath, readDir, unlink, extname } from '@/utils/fs'
import { NativeModules } from 'react-native'
import { readLyric as _readLyric, readPic as _readPic } from 'react-native-local-media-metadata'
export {
  type MusicMetadata,
  type MusicMetadataFull,
  readMetadata,
  writeMetadata,
  writePic,
  writeLyric,
} from 'react-native-local-media-metadata'

let ensurePicCache: Promise<void> | undefined
const picCachePath = temporaryDirectoryPath + '/local-media-metadata'

export const scanAudioFiles = async(dirPath: string) => {
  const files = await readDir(dirPath)
  return files.filter(file => {
    if (file.mimeType?.startsWith('audio/')) return true
    if (extname(file?.name ?? '') === 'ogg') return true
    return false
  }).map(file => file)
}

const filePath = (value: string) => {
  if (!value.startsWith('file://')) return value
  const raw = value.slice(7)
  try { return decodeURIComponent(raw) } catch { return raw }
}
export const readPic = async(path: string): Promise<string> => {
  ensurePicCache ??= unlink(picCachePath).catch(() => {}).then(() => {})
  await ensurePicCache
  const source = filePath(path)
  const embedded = await NativeModules.FsDocuments.embeddedCover(source).catch(() => '')
  return embedded || _readPic(source, picCachePath)
}

// export interface MusicMetadata {
//   type: 'mp3' | 'flac' | 'ogg' | 'wav'
//   bitrate: string
//   interval: number
//   size: number
//   ext: 'mp3' | 'flac' | 'ogg' | 'wav'
//   albumName: string
//   singer: string
//   name: string
// }
// export const readMetadata = async(filePath: string): Promise<MusicMetadata | null> => {
//   return LocalMediaModule.readMetadata(filePath)
// }

// export const readPic = async(filePath: string): Promise<string> => {
//   return LocalMediaModule.readPic(filePath)
// }

// export const readLyric = async(filePath: string): Promise<string> => {
//   return LocalMediaModule.readLyric(filePath)
// }



export const readLyric = async(path: string, sidecar = true): Promise<string> => {
  const source = filePath(path)
  const embedded: string = await NativeModules.FsDocuments.embeddedLyric(source).catch(() => '')
  if (embedded?.trim()) return embedded
  return _readLyric(source, sidecar)
}
