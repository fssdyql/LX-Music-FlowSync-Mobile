import { davInstance } from '@/core/engines/webdavAuth'
import { NativeModules } from 'react-native'
import TrackPlayer, { State } from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import { defaultUrl } from '@/config'
// import { action as playerAction } from '@/store/modules/player'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'


const list: LX.Player.Track[] = []

const defaultUserAgent = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'
const httpRxp = /^(?:(?:https?|file|content):\/\/.+|\/.+)/

export const state = {
  isPlaying: false,
  prevDuration: -1,
}

const formatMusicInfo = (musicInfo: LX.Player.PlayMusic) => {
  return 'progress' in musicInfo ? {
    id: musicInfo.id,
    pic: musicInfo.metadata.musicInfo.meta.picUrl,
    name: musicInfo.metadata.musicInfo.name,
    singer: musicInfo.metadata.musicInfo.singer,
    album: musicInfo.metadata.musicInfo.meta.albumName,
  } : {
    id: musicInfo.id,
    pic: musicInfo.meta.picUrl,
    name: musicInfo.name,
    singer: musicInfo.singer,
    album: musicInfo.meta.albumName,
  }
}

const getCurrentFullLyric = (targetId: string | null) => {
  return (settingState.setting['player.isShowBluetoothFullLyric'] && targetId &&
      playerState.musicInfo.id == targetId && playerState.musicInfo.lrc)
    ? playerState.musicInfo.lrc
    : undefined
}

const buildTracks = (musicInfo: LX.Player.PlayMusic, url?: LX.Player.Track['url'], duration?: LX.Player.Track['duration']): LX.Player.Track[] => {
  const mInfo = formatMusicInfo(musicInfo)
  const track = [] as LX.Player.Track[]
  const isShowNotificationImage = settingState.setting['player.isShowNotificationImage']
  const album = mInfo.album || undefined
  const artwork = isShowNotificationImage && mInfo.pic && httpRxp.test(mInfo.pic) ? mInfo.pic : undefined
  const lyric = getCurrentFullLyric(mInfo.id)
  if (url) {
    track.push({
      id: `${mInfo.id}__//${Math.random()}__//audio`,
      url,
      title: mInfo.name || 'Unknow',
      artist: mInfo.singer || 'Unknow',
      album,
      artwork,
      userAgent: defaultUserAgent,
      musicId: mInfo.id,
      lyric,
      // original: { ...musicInfo },
      duration,
    })
  }
  track.push({
    id: `${mInfo.id}__//${Math.random()}__//default`,
    url: defaultUrl,
    title: mInfo.name || 'Unknow',
    artist: mInfo.singer || 'Unknow',
    album,
    artwork,
    musicId: mInfo.id,
    lyric,
    // original: { ...musicInfo },
    duration: 0,
  })
  return track
  // console.log('buildTrack', musicInfo.name, url)
}
// const buildTrack = (musicInfo: LX.Player.PlayMusic, url: LX.Player.Track['url'], duration?: LX.Player.Track['duration']): LX.Player.Track => {
//   const mInfo = formatMusicInfo(musicInfo)
//   const isShowNotificationImage = settingState.setting['player.isShowNotificationImage']
//   const album = mInfo.album || undefined
//   const artwork = isShowNotificationImage && mInfo.pic && httpRxp.test(mInfo.pic) ? mInfo.pic : undefined
//   return url
//     ? {
//         id: `${mInfo.id}__//${Math.random()}__//${url}`,
//         url,
//         title: mInfo.name || 'Unknow',
//         artist: mInfo.singer || 'Unknow',
//         album,
//         artwork,
//         userAgent: defaultUserAgent,
//         musicId: `${mInfo.id}`,
//         original: { ...musicInfo },
//         duration,
//       }
//     : {
//         id: `${mInfo.id}__//${Math.random()}__//default`,
//         url: defaultUrl,
//         title: mInfo.name || 'Unknow',
//         artist: mInfo.singer || 'Unknow',
//         album,
//         artwork,
//         musicId: `${mInfo.id}`,
//         original: { ...musicInfo },
//         duration: 0,
//       }
// }

export const isTempTrack = (trackId: string) => /\/\/default$/.test(trackId)


export const getCurrentTrackId = async() => {
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  if (currentTrackIndex == null || currentTrackIndex < 0) return undefined
  const nativeTrack = await TrackPlayer.getTrack(currentTrackIndex)
  return nativeTrack?.id == null ? undefined : String(nativeTrack.id)
}
export const getCurrentTrack = async() => {
  const currentTrackIndex = await TrackPlayer.getCurrentTrack()
  return list[currentTrackIndex]
}

export const updateMetaData = async(musicInfo: LX.Player.MusicInfo, isPlay: boolean, force = false) => {
  if (!force && isPlay == state.isPlaying) {
    const duration = await TrackPlayer.getDuration()
    if (state.prevDuration != duration) {
      state.prevDuration = duration
      const trackInfo = await getCurrentTrack()
      if (trackInfo && musicInfo) {
        delayUpdateMusicInfo(musicInfo)
      }
    }
  } else {
    const [duration, trackInfo] = await Promise.all([TrackPlayer.getDuration(), getCurrentTrack()])
    state.prevDuration = duration
    if (trackInfo && musicInfo) {
      delayUpdateMusicInfo(musicInfo)
    }
  }
}

export const initTrackInfo = async(musicInfo: LX.Player.PlayMusic, mInfo: LX.Player.MusicInfo) => {
  if (typeof NativeModules?.TrackPlayerModule?.fsReplaceTrack === 'function') {
    // A restored but paused song has no native resource yet. Seek when the URL is ready.
    // A paused cold start has no player queue. Publish the saved item directly to MediaSession.
    global.lx.playerTrackId = ''
    const restored = formatMusicInfo(musicInfo)
    if (playerState.playMusicInfo.musicInfo?.id !== restored.id) return
    ++metadataEpoch
    const progress = playerState.progress
    const current = mInfo.id === restored.id ? mInfo : undefined
    const pic = current?.pic || restored.pic
    state.isPlaying = false
    state.prevDuration = progress.maxPlayTime || 0
    await TrackPlayer.updateNowPlayingMetadata({
      title: current?.name || restored.name || '',
      artist: current?.singer || restored.singer || '',
      album: current?.album || restored.album || '',
      artwork: settingState.setting['player.isShowNotificationImage'] && pic && httpRxp.test(pic) ? pic : undefined,
      duration: state.prevDuration,
      elapsedTime: progress.nowPlayTime || 0,
      lyric: getCurrentFullLyric(restored.id) || '',
    }, false)
    return
  }
  const tracks = buildTracks(musicInfo)
  await TrackPlayer.add(tracks).then(() => list.push(...tracks))
  const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
  await TrackPlayer.skip(queue.findIndex(t => t.id == tracks[0].id))
  delayUpdateMusicInfo(mInfo)
}


const handlePlayMusic = async(musicInfo: LX.Player.PlayMusic, url: string, time: number, id: number) => {
  const current = () => id === actionId && !global.lx.isPlayedStop && playerState.playMusicInfo.musicInfo?.id === musicInfo.id
  const tracks = buildTracks(musicInfo, url)
  const track = tracks[0]
  // On Android, submit one plain payload on the service looper. The silence item is native.
  const android = NativeModules?.TrackPlayerModule as { fsReplaceTrack?: (json: string, seconds: number) => Promise<void> } | undefined
  if (typeof android?.fsReplaceTrack === 'function') {
    if (!current()) return
    const oldId = global.lx.playerTrackId
    const previousItems = list.slice()
    const nextId = String(track.id)
    global.lx.playerTrackId = nextId
    list.splice(0, list.length, ...tracks)
    try {
      const fsDavId = davInstance('meta' in musicInfo && musicInfo.meta && 'mf' in musicInfo.meta ? musicInfo.meta.mf : undefined, url)
      await android.fsReplaceTrack(JSON.stringify({ ...track, endId: tracks[1].id, fsDavId }), Number.isFinite(time) && time > 0 ? time : 0)
      if (current() && playerState.musicInfo?.id === musicInfo.id) delayUpdateMusicInfo(playerState.musicInfo)
    } catch (error) {
      if (global.lx.playerTrackId === nextId) {
        global.lx.playerTrackId = oldId
        list.splice(0, list.length, ...previousItems)
      }
      throw error
    }
    return
  }
  const previous = await TrackPlayer.getCurrentTrack()
  if (!current()) return
  await TrackPlayer.add(tracks)
  list.push(...tracks)
  const queue = await TrackPlayer.getQueue() as LX.Player.Track[]
  if (!current()) return
  const target = queue.findIndex(t => t.id === track.id)
  if (target < 0) throw new Error('Track not found after enqueue')
  if (previous != null && previous >= 0) await TrackPlayer.pause()
  if (!current()) return
  if (target !== previous) await TrackPlayer.skip(target)
  if (time > 0) await TrackPlayer.seekTo(time)
  if (!current()) return
  global.lx.playerTrackId = String(track.id)
  await TrackPlayer.play()
  if (target > 0 && current()) {
    await TrackPlayer.remove(Array.from({ length: target }, (_, i) => i)).then(() => { list.splice(0, target) }).catch(() => {})
  }
}
let playPromise: Promise<void> = Promise.resolve()
let actionId = 0
export const cancelQueuedPlay = () => { actionId++ }
export const playMusic = (musicInfo: LX.Player.PlayMusic, url: string, time: number): Promise<void> => {
  const id = ++actionId
  const task = playPromise.then(async() => {
    if (id !== actionId || global.lx.isPlayedStop || playerState.playMusicInfo.musicInfo?.id !== musicInfo.id) return
    await handlePlayMusic(musicInfo, url, time, id)
  })
  playPromise = task.catch(() => {})
  return task
}

// Each update is a complete snapshot, never borrowing the previous track's artwork.
let metadataEpoch = 0
const updateMetaInfo = async(mInfo: LX.Player.MusicInfo) => {
  const id = mInfo.id
  const epoch = ++metadataEpoch
  if (!id || !global.lx.playerStatus.isInitialized || playerState.playMusicInfo.musicInfo?.id !== id) return
  const [status, duration] = await Promise.all([TrackPlayer.getState(), TrackPlayer.getDuration()])
  if (epoch !== metadataEpoch || id !== playerState.playMusicInfo.musicInfo?.id || id !== playerState.musicInfo.id) return
  const settings = settingState.setting
  const remote = settings['player.isShowBluetoothLyric'] && playerState.lastLyric
  state.isPlaying = status === State.Playing
  state.prevDuration = duration > 0 ? duration : playerState.progress.maxPlayTime || 0
  const data = playerState.musicInfo
  await TrackPlayer.updateNowPlayingMetadata({
    title: remote || data.name || '',
    artist: remote ? [data.name, data.singer].filter(Boolean).join(' - ') : data.singer || '',
    album: data.album || '',
    artwork: settings['player.isShowNotificationImage'] ? data.pic || undefined : undefined,
    duration: state.prevDuration,
    elapsedTime: playerState.progress.nowPlayTime || 0,
    lyric: getCurrentFullLyric(id) || '',
  }, state.isPlaying)
}
export const delayUpdateMusicInfo = (music: LX.Player.MusicInfo) => {
  void updateMetaInfo(music).catch(() => { console.warn('FS: metadata refresh failed') })
}
