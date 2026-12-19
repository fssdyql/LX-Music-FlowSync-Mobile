import { getPicUrl } from '@/core/music/online'
import { downloadFile, unlink } from '@/utils/fs'
import { writePic } from '@/utils/localMediaMetadata'

export async function writeDownloadCover(song: LX.Music.MusicInfoOnline, audio: string) {
  const url = await getPicUrl({ musicInfo: song, isRefresh: false })
  if (!url || !/^https?:\/\//i.test(url)) throw Error('No cover')
  const cover = audio + '.cover.jpg'
  try {
    const { statusCode, bytesWritten } = await downloadFile(url, cover, {
      connectionTimeout: 10000, readTimeout: 15000,
    }).promise
    if (statusCode < 200 || statusCode >= 300 || !bytesWritten || bytesWritten > 12 * 1024 * 1024) throw Error('Invalid cover')
    await writePic(audio, cover)
  } finally {
    await unlink(cover).catch(() => {})
  }
}
