// import { dateFormat } from '@/utils/common'
import listState from '@/store/list/state'
import { setListUpdateTime } from '@/utils/data'
import { overwriteListMusics, setFetchingListStatus } from './list'
import { getListDetailAll } from '@/core/songlist'
import { getListDetailAll as getBoardListAll } from '@/core/leaderboard'

const fetchList = async(source: LX.OnlineSource, sourceListId: string) => {
  if (sourceListId.startsWith('board__')) {
    const board = sourceListId.slice(7)
    if (!board) throw Error('Missing board ID')
    return getBoardListAll(board, true)
  }
  return getListDetailAll(source, sourceListId, true)
}

export default async(target: LX.List.UserListInfo, automatic = false) => {
  const { id, source, sourceListId } = target
  if (!source || !sourceListId || listState.fetchingListStatus[id]) return
  setFetchingListStatus(id, true)
  try {
    const songs = await fetchList(source, sourceListId)
    if (!Array.isArray(songs) || (automatic && !songs.length)) return
    const current = listState.userList.find(row => row.id === id)
    if (!current || current.source !== source || current.sourceListId !== sourceListId) return
    await overwriteListMusics(id, songs)
    await setListUpdateTime(id, Date.now())
  } finally {
    setFetchingListStatus(id, false)
  }
}
