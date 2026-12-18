import { getPlayInfo } from '@/utils/data'
import { getListMusics } from '@/core/list'
import { playList, play } from '@/core/player/player'
import { savedIndex } from '@/core/player/resume'
import playerState from '@/store/player/state'

export default async(setting: LX.AppSetting) => {
  global.lx.restorePlayInfo = null
  const info = await getPlayInfo()
  if (!info?.listId) return
  const list = await getListMusics(info.listId)
  const index = savedIndex(info, list)
  if (index < 0) return
  const id = list[index].id
  global.lx.restorePlayInfo = { ...info, index, trackId: id }
  try {
    await playList(info.listId, index)
  } finally { global.lx.restorePlayInfo = null }
  if (setting['player.startupAutoPlay'] && playerState.playMusicInfo.musicInfo?.id === id) play()
}
