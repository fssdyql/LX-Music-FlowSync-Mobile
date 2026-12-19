import musicSdk from '@/utils/musicSdk'
import listState from '@/store/list/state'
import { getData, saveData } from '@/plugins/storage'
import syncSourceList from './syncSourceList'

const selectionKey = 'fs.autoUpdateListIds.v1'
export const canSync = (row: LX.List.UserListInfo) => !!(row.source && row.sourceListId && musicSdk[row.source]?.songList)
export const syncableLists = () => listState.userList.filter(canSync)
export async function getAutoUpdates() {
  const ids = await getData<string[]>(selectionKey)
  return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [])
}
export const saveAutoUpdates = async(ids: ReadonlySet<string>) => {
  await saveData(selectionKey, syncableLists().filter(row => ids.has(row.id)).map(row => row.id))
}

let started = false
export async function runAutoUpdates() {
  if (started) return
  started = true
  const selected = await getAutoUpdates()
  for (const id of selected) {
    const row = listState.userList.find(item => item.id === id)
    if (!row || !canSync(row) || listState.fetchingListStatus[id]) continue
    try { await syncSourceList(row, true) } catch { /* Keep processing independent lists. */ }
  }
}
