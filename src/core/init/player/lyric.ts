import settings from '@/store/setting/state'
import { delayUpdateMusicInfo } from '@/plugins/player/playList'
import { init as initLyricPlayer, toggleTranslation, toggleRoma, play, pause, stop, setLyric, setPlaybackRate } from '@/core/lyric'
import { updateSetting } from '@/core/common'
import { onDesktopLyricPositionChange, showDesktopLyric, onLyricLinePlay, showRemoteLyric } from '@/core/desktopLyric'
import playerState from '@/store/player/state'
import { updateNowPlayingTitles } from '@/plugins/player/utils'
import { setLastLyric } from '@/core/player/playInfo'

const updateRemoteLyric = async(lrc?: string) => {
  setLastLyric(lrc)
  if (lrc == null) {
    void updateNowPlayingTitles({
      title: playerState.musicInfo.name,
      artist: playerState.musicInfo.singer ?? '',
      album: playerState.musicInfo.album ?? '',
    })
  } else {
    void updateNowPlayingTitles({
      title: lrc,
      artist: `${playerState.musicInfo.name}${playerState.musicInfo.singer ? ` - ${playerState.musicInfo.singer}` : ''}`,
      album: playerState.musicInfo.album ?? '',
    })
  }
}

export default async(setting: LX.AppSetting) => {
  await initLyricPlayer()
  await Promise.all([
    setPlaybackRate(setting['player.playbackRate']),
    toggleTranslation(setting['player.isShowLyricTranslation']),
    toggleRoma(setting['player.isShowLyricRoma']),
  ])

  if (setting['desktopLyric.enable']) {
    showDesktopLyric().catch(() => {
      updateSetting({ 'desktopLyric.enable': false })
    })
  }
  if (setting['player.isShowBluetoothLyric']) {
    showRemoteLyric(true).catch(() => {
      updateSetting({ 'player.isShowBluetoothLyric': false })
    })
  }
  onDesktopLyricPositionChange(position => {
    updateSetting({
      'desktopLyric.position.x': position.x,
      'desktopLyric.position.y': position.y,
    })
  })
  onLyricLinePlay(({ text }) => {
    if (!settings.setting['player.isShowBluetoothLyric']) return
    if (!text) {
      void updateRemoteLyric()
    } else {
      void updateRemoteLyric(text)
    }
  })


  let revision = 0
  const syncLyricOptions = async(keys: Array<keyof LX.AppSetting>) => {
    if (!keys.some(key => ['player.isShowBluetoothLyric', 'player.isShowBluetoothFullLyric', 'player.isShowLyricTranslation', 'player.isShowLyricRoma', 'player.showKaraoke'].includes(key))) return
    const version = ++revision
    const pref = settings.setting
    if (keys.includes('player.isShowBluetoothLyric')) {
      if (!pref['player.isShowBluetoothLyric']) setLastLyric()
      await showRemoteLyric(pref['player.isShowBluetoothLyric'])
    }
    if (version !== revision) return
    await Promise.all([toggleTranslation(pref['player.isShowLyricTranslation']), toggleRoma(pref['player.isShowLyricRoma'])])
    if (version !== revision) return
    await setLyric()
    if (version === revision) delayUpdateMusicInfo(playerState.musicInfo)
  }
  global.state_event.on('configUpdated', keys => { void syncLyricOptions(keys).catch(() => console.warn('FS lyric settings refresh failed')) })
  global.app_event.on('play', play)
  global.app_event.on('pause', pause)
  global.app_event.on('stop', stop)
  global.app_event.on('error', pause)
  global.app_event.on('musicToggled', stop)
  global.app_event.on('lyricUpdated', setLyric)
}
