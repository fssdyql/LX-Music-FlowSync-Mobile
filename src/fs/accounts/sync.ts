import { createList, overwriteListMusics } from '@/core/list'
import { getListDetailAll } from '@/core/songlist'
import listState from '@/store/list/state'
import type { Provider, RemoteList } from './index'

// Only replace lists created by this feature, never a similarly named local playlist.
export async function syncPlaylist(source: Provider, remote: RemoteList) {
  const id = 'userlist_fs_account_' + source + '_' + remote.id
  const songs = await getListDetailAll(source, remote.id, true)
  if (!songs?.length) throw new Error('Playlist unavailable')
  if (listState.userList.some(item => item.id === id)) {
    await overwriteListMusics(id, songs)
  } else {
    await createList({ id, name: remote.name, list: songs, source, sourceListId: remote.id })
  }
}
