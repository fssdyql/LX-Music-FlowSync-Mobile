import { NativeModules } from 'react-native'
/* eslint-disable @typescript-eslint/no-misused-promises */
import TrackPlayer, { State as TPState, Event as TPEvent } from 'react-native-track-player'
// import { store } from '@/store'
// import { action as playerAction, STATUS } from '@/store/modules/player'
import { isTempId, isEmpty } from './utils'
// import { play as lrcPlay, pause as lrcPause } from '@/core/lyric'
import { exitApp } from '@/core/common'
import { getCurrentTrackId } from './playList'
import playerState from '@/store/player/state'
import { pause, play, playNext, playPrev } from '@/core/player/player'

let isInitialized = false

// let retryTrack: LX.Player.Track | null = null
// let retryGetUrlId: string | null = null
// let retryGetUrlNum = 0
// let errorTime = 0
// let prevDuration = 0
// let isPlaying = false

// 销毁播放器并退出
const handleExitApp = async(reason: string) => {
  global.lx.isPlayedStop = false
  exitApp(reason)
}


const registerPlaybackService = async() => {
  if (isInitialized) return

  console.log('reg services...')
  TrackPlayer.addEventListener(TPEvent.RemotePlay, () => {
    // console.log('remote-play')
    play()
  })

  TrackPlayer.addEventListener(TPEvent.RemotePause, () => {
    // console.log('remote-pause')
    void pause()
  })

  TrackPlayer.addEventListener(TPEvent.RemoteNext, () => {
    // console.log('remote-next')
    void playNext()
  })

  TrackPlayer.addEventListener(TPEvent.RemotePrevious, () => {
    // console.log('remote-previous')
    void playPrev()
  })

  TrackPlayer.addEventListener(TPEvent.RemoteStop, () => {
    // console.log('remote-stop')
    void handleExitApp('Remote Stop')
  })

  // TrackPlayer.addEventListener(TPEvent.RemoteDuck, async({ permanent, paused, ducking }) => {
  //   console.log('remote-duck')
  //   if (paused) {
  //     store.dispatch(playerAction.setStatus({ status: STATUS.pause, text: '已暂停' }))
  //     lrcPause()
  //   } else {
  //     store.dispatch(playerAction.setStatus({ status: STATUS.playing, text: '播放中...' }))
  //     TrackPlayer.getPosition().then(position => {
  //       lrcPlay(position * 1000)
  //     })
  //   }
  // })

  TrackPlayer.addEventListener(TPEvent.PlaybackError, async(err: any) => {
    console.log('playback-error', err)
    global.app_event.error()
    global.app_event.playerError()
  })

  TrackPlayer.addEventListener(TPEvent.RemoteSeek, async({ position }) => {
    global.app_event.setProgress(position as number)
  })

  TrackPlayer.addEventListener(TPEvent.PlaybackState, async info => {
    if (global.lx.gettingUrlId || isTempId()) return
    // let currentIsPlaying = false

    switch (info.state) {
      case TPState.None:
        // console.log('state', 'State.NONE')
        break
      case TPState.Ready:
      case TPState.Stopped:
      case TPState.Paused:
        global.app_event.playerPause()
        global.app_event.pause()
        break
      case TPState.Playing:
        global.app_event.playerPlaying()
        global.app_event.play()
        break
      case TPState.Buffering:
        global.app_event.pause()
        global.app_event.playerWaiting()
        break
      case TPState.Connecting:
        global.app_event.playerLoadstart()
        break
      default:
        // console.log('playback-state', info)
        break
    }
    if (global.lx.isPlayedStop) return handleExitApp('Timeout Exit')

    // console.log('currentIsPlaying', currentIsPlaying, global.lx.playInfo.isPlaying)
    // void updateMetaData(global.lx.store_playMusicInfo.musicInfo, currentIsPlaying)
  })
  let changeSequence = 0
  let lastEnded = ''
  TrackPlayer.addEventListener(TPEvent.PlaybackQueueEnded, async event => {
    const id = (event as { fsTrackId?: string })?.fsTrackId
    const current = playerState.playMusicInfo.musicInfo
    if (!id || !current || id !== global.lx.playerTrackId || id === lastEnded || global.lx.gettingUrlId || isTempId(id)) return
    if (!id.startsWith(String(current.id) + '__//')) return
    if (global.lx.isPlayedStop) return handleExitApp('Timeout Exit')
    lastEnded = id
    global.lx.playerTrackId = ''
    global.app_event.playerPause()
    global.app_event.pause()
    global.app_event.playerEnded()
    global.app_event.playerEmptied()
  })
  TrackPlayer.addEventListener(TPEvent.PlaybackTrackChanged, async info => {
    // Atomic playback owns its ID; a late queue read must not revive a stopped song.
    if (typeof NativeModules?.TrackPlayerModule?.fsReplaceTrack === 'function') return
    const change = ++changeSequence
    const id = await getCurrentTrackId().catch(() => undefined)
    if (change !== changeSequence || !id) return
    const current = playerState.playMusicInfo.musicInfo
    if (!current || !id.startsWith(String(current.id) + '__//')) return
    global.lx.playerTrackId = id
    if (info.track == null || !isEmpty(id) || id === lastEnded) return
    if (global.lx.isPlayedStop) return handleExitApp('Timeout Exit')
    if (global.lx.gettingUrlId) return
    lastEnded = id
    await TrackPlayer.pause()
    if (global.lx.playerTrackId !== id || playerState.playMusicInfo.musicInfo !== current) return
    global.app_event.playerPause()
    global.app_event.pause()
    global.app_event.playerEnded()
    global.app_event.playerEmptied()
  })

  isInitialized = true
}


export default () => {
  if (global.lx.playerStatus.isRegisteredService) return
  console.log('handle registerPlaybackService...')
  TrackPlayer.registerPlaybackService(() => registerPlaybackService)
  global.lx.playerStatus.isRegisteredService = true
}
