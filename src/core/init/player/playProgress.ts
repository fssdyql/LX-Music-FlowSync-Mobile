import { updateListMusics } from '@/core/list'
import { setMaxplayTime, setNowPlayTime } from '@/core/player/progress'
import { registerProgressFlush, serialWriter } from '@/core/player/resume'
import { setCurrentTime, getDuration, getPosition } from '@/plugins/player'
import { formatPlayTime2 } from '@/utils/common'
import { savePlayInfo } from '@/utils/data'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { onScreenStateChange } from '@/utils/nativeModules/utils'
import { AppState } from 'react-native'

export default () => {
  let timer: number | null = null
  let screenOn = true
  let epoch = 0
  let lastWrite = 0
  let seekToken = 0
  let stopped = false
  const write = serialWriter<LX.Player.SavedPlayInfo>(savePlayInfo)
  const remember = () => settingState.setting['player.isSavePlayTime']
  const realTrack = () => {
    const song = playerState.playMusicInfo.musicInfo
    return !!song && !global.lx.gettingUrlId && global.lx.playerTrackId?.startsWith(song.id + '__//') && global.lx.playerTrackId.endsWith('__//audio')
  }
  const save = async() => {
    const { listId, musicInfo, isTempPlay } = playerState.playMusicInfo
    if (!listId || !musicInfo || isTempPlay || global.lx.restorePlayInfo || (stopped && remember())) return
    const { nowPlayTime, maxPlayTime } = playerState.progress
    lastWrite = Date.now()
    await write({ listId, trackId: musicInfo.id, index: playerState.playInfo.playIndex,
      time: remember() && Number.isFinite(nowPlayTime) ? Math.max(0, nowPlayTime) : 0,
      maxTime: Number.isFinite(maxPlayTime) ? Math.max(0, maxPlayTime) : 0 }).catch(() => {})
  }
  const sample = async(force = false) => {
    const version = epoch
    const id = global.lx.playerTrackId
    if (realTrack() && !seekToken && (remember() || (!force && screenOn))) {
      const seconds = await getPosition().catch(() => NaN)
      if (version !== epoch || id !== global.lx.playerTrackId || !realTrack()) return
      if (seconds > 0 && Number.isFinite(seconds)) setNowPlayTime(seconds)
    }
    if (force || (remember() && Date.now() - lastWrite >= 2000)) await save()
  }
  const persist = async() => {
    epoch++
    await sample(true)
  }
  registerProgressFlush(persist)
  const stopTimer = () => {
    if (timer != null) BackgroundTimer.clearInterval(timer)
    timer = null
  }
  const startTimer = () => {
    stopTimer()
    if (!screenOn && !remember()) return
    timer = BackgroundTimer.setInterval(() => { void sample() }, screenOn ? 1000 / settingState.setting['player.playbackRate'] : 5000)
    void sample()
  }
  const getMaxTime = async() => {
    const current = playerState.playMusicInfo
    const duration = await getDuration().catch(() => 0)
    if (current !== playerState.playMusicInfo || !Number.isFinite(duration) || duration <= 0) return
    setMaxplayTime(duration)
    const song = current.musicInfo
    if (current.listId && song && 'source' in song && !song.interval) {
      void updateListMusics([{ id: current.listId, musicInfo: { ...song, interval: formatPlayTime2(duration) } }])
    }
  }
  global.app_event.on('play', () => { stopped = false; void getMaxTime(); startTimer() })
  global.app_event.on('pause', () => { stopTimer(); void persist() })
  global.app_event.on('stop', () => {
    stopTimer()
    epoch++
    // The UI resets to zero at stop. A following pause or exit must not persist that reset.
    void save()
    stopped = true
    setNowPlayTime(0)
    setMaxplayTime(0)
  })
  global.app_event.on('error', () => { stopTimer(); epoch++ })
  global.app_event.on('setProgress', (time: number, maxTime?: number) => {
    if (!playerState.musicInfo.id || !Number.isFinite(time) || time < 0) return
    stopped = false
    const version = ++epoch
    setNowPlayTime(time)
    if (maxTime != null) setMaxplayTime(maxTime)
    void save()
    if (!realTrack()) return
    seekToken = version
    void setCurrentTime(time).catch(() => {}).finally(() => { if (version === seekToken) seekToken = 0 })
  })
  global.app_event.on('musicToggled', () => {
    stopped = false
    stopTimer(); epoch++; seekToken = 0
    if (!global.lx.restorePlayInfo) void save()
  })
  global.state_event.on('configUpdated', keys => {
    if (keys.includes('player.isSavePlayTime')) void save()
    if (playerState.isPlay && (keys.includes('player.playbackRate') || keys.includes('player.isSavePlayTime'))) startTimer()
  })
  onScreenStateChange(state => {
    screenOn = state === 'ON'
    if (!screenOn) void persist()
    if (playerState.isPlay) startTimer()
  })
  AppState.addEventListener('change', state => {
    if (state !== 'active') { void persist(); return }
    screenOn = true
    if (playerState.isPlay) startTimer()
  })
}
