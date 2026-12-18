import { initDownloads } from '@/fs/downloadQueue'
import { initHistory } from '@/fs/history'
import initPlayer from './player'
import { installAudioEvents } from '@/plugins/player/nativeAudio'
import initPlayInfo from './playInfo'
import initPlayStatus from './playStatus'
import initPlayerEvent from './playerEvent'
import initWatchList from './watchList'
import initPlayProgress from './playProgress'
import initPreloadNextMusic from './preloadNextMusic'
import initLyric from './lyric'

export default async(setting: LX.AppSetting) => {
  installAudioEvents()
  await initPlayer(setting)
  await initLyric(setting)
  initPlayStatus()
  initPlayerEvent()
  await initHistory()
  await initDownloads()
  initWatchList()
  initPlayProgress()
  initPreloadNextMusic()
  await initPlayInfo(setting)
}
