import TrackPlayer from 'react-native-track-player'
import { shouldOffload, connectAudio } from './nativeAudio'
import { updateOptions, setVolume, setPlaybackRate, migratePlayerCache } from './utils'

// const listenEvent = () => {
//   TrackPlayer.addEventListener('playback-error', err => {
//     console.log('playback-error', err)
//   })
//   TrackPlayer.addEventListener('playback-state', info => {
//     console.log('playback-state', info)
//   })
//   TrackPlayer.addEventListener('playback-track-changed', info => {
//     console.log('playback-track-changed', info)
//   })
//   TrackPlayer.addEventListener('playback-queue-ended', info => {
//     console.log('playback-queue-ended', info)
//   })
// }

let starting: Promise<void> | null = null
const initial = async({ volume, playRate, cacheSize, isHandleAudioFocus, isEnableAudioOffload }: {
  volume: number
  playRate: number
  cacheSize: number
  isHandleAudioFocus: boolean
  isEnableAudioOffload: boolean
}) => {
  if (starting) return starting
  if (global.lx.playerStatus.isInitialized) return
  global.lx.playerStatus.isIniting = true
  starting = (async() => {
    await migratePlayerCache()
    await TrackPlayer.setupPlayer({
      maxCacheSize: cacheSize * 1024,
      maxBuffer: 1000,
      waitForBuffer: true,
      handleAudioFocus: isHandleAudioFocus,
      audioOffload: shouldOffload(isEnableAudioOffload),
      autoUpdateMetadata: true,
    })
    global.lx.playerStatus.isInitialized = true
    connectAudio()
    await updateOptions()
    await setVolume(volume)
    await setPlaybackRate(playRate)
    // listenEvent()
  })().finally(() => {
    starting = null
    global.lx.playerStatus.isIniting = false
  })
  return starting
}


const isInitialized = () => global.lx.playerStatus.isInitialized


export {
  initial,
  isInitialized,
  setVolume,
  setPlaybackRate,
}

export {
  setResource,
  setPause,
  setPlay,
  setCurrentTime,
  getDuration,
  setStop,
  resetPlay,
  getPosition,
  updateMetaData,
  onStateChange,
  isEmpty,
  useBufferProgress,
  initTrackInfo,
} from './utils'
