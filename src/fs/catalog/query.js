import kwAlbum from '@/utils/musicSdk/kw/album'
import kgAlbum from '@/utils/musicSdk/kg/album'
import mgAlbum from '@/utils/musicSdk/mg/album'
import kgArtist from '@/utils/musicSdk/kg/singer'
import txArtist from '@/utils/musicSdk/tx/singer'
import wyArtist from '@/utils/musicSdk/wy/singer'
import kw from '@/utils/musicSdk/kw/musicSearch'
import kg from '@/utils/musicSdk/kg/musicSearch'
import tx from '@/utils/musicSdk/tx/musicSearch'
import wy from '@/utils/musicSdk/wy/musicSearch'
import mg from '@/utils/musicSdk/mg/musicSearch'
import { eapiRequest } from '@/utils/musicSdk/wy/utils/index'
import { sameName, sameArtist, artistsOf, stableId, songHint } from './catalogIdentity'
import { toNewMusicInfo } from '@/utils'
const sdk = { kw, kg, tx, wy, mg }
const convert = row => {
  if (row?.meta && row.id) return row
  if (!row?.source || !row.name) return null
  return toNewMusicInfo(row)
}
export async function searchTracks(source, keyword, page = 1) {
  if (!sdk[source]) return []
  const result = await sdk[source].search(keyword, page, 40)
  return (result.list || []).map(convert).filter(Boolean)
}
const artistNames = item => (item.artists || item.ar || (item.artist ? [item.artist] : [])).map(x => x.name).join('、')
const wyEntity = (item, type) => ({ id: stableId(item.id), source: 'wy', type, name: item.name, author: artistNames(item), img: item.picUrl || item.img1v1Url || '', count: item.size || item.musicSize || 0 })
const bundle = (source, type, rows) => {
  const map = new Map()
  for (const song of rows) {
    const hint = songHint(song)
    const options = type === 'album' ? [{ id: hint.albumId, name: song.meta.albumName }] : (hint.artists?.length ? hint.artists : artistsOf({}, song.singer))
    for (const option of options) {
      if (!option.name) continue
      const key = option.id || option.name + (type === 'album' ? ':' + song.singer : '')
      if (!map.has(key)) map.set(key, { id: option.id || '', name: option.name, type, source, author: type === 'album' ? song.singer : '', img: song.meta.picUrl, songs: [] })
      map.get(key).songs.push(song)
    }
  }
  return [...map.values()]
}
async function query(source, type, keyword, page) {
  if (source === 'wy') {
    try {
      const { body } = await eapiRequest('/api/cloudsearch/pc', { s: keyword, type: type === 'album' ? 10 : 100, limit: 30, offset: (page - 1) * 30, total: true }).promise
      const data = body?.result?.[type === 'album' ? 'albums' : 'artists']
      if (Array.isArray(data)) return data.map(row => wyEntity(row, type))
    } catch {}
  }
  const rows = await searchTracks(source, keyword, page)
  return bundle(source, type, rows).filter(item => item.name.toLowerCase().includes(keyword.toLowerCase()) || item.author?.toLowerCase().includes(keyword.toLowerCase()))
}
export async function searchCatalog(source, type, keyword, page = 1) {
  const sources = sdk[source] ? [source] : Object.keys(sdk)
  const results = await Promise.all(sources.map(s => query(s, type, keyword.trim(), page).catch(() => null)))
  if (results.every(r => !r)) throw Error('Catalogue unavailable')
  return results.flatMap(x => x || [])
}
export function fromSong(song, type) {
  const source = sdk[song.source] ? song.source : 'all'
  const hint = songHint(song)
  if (type === 'album') return [{ source, name: song.meta.albumName || '', author: song.singer, id: hint.albumId, type }]
  const names = hint.artists?.length ? hint.artists : String(song.singer).split(/[、&/]/).map(name => ({ name: name.trim() }))
  return names.filter(x => x.name).map(x => ({ source, type, name: x.name, id: stableId(x.id), author: '' }))
}
export async function getDetail(item, mode, page = 1) {
  const { source, type, name } = item
  let id = item.id
  if (id && /^[a-zA-Z0-9_-]+$/.test(String(id))) {
    try {
      let result
      if (type === 'album') {
        if (source === 'kw') result = await kwAlbum.getAlbumListDetail(id, page)
        if (source === 'kg') result = await kgAlbum.getAlbumDetail(id, page, 40)
        if (source === 'mg') result = await mgAlbum.getAlbumDetail(id, page)
      } else {
        if (source === 'kg') result = await (mode === 'album' ? kgArtist.getSingerAlbumList(id, page, 40) : kgArtist.getSingerSongList(id, page, 40))
        if (source === 'tx' || source === 'wy') {
          const api = source === 'tx' ? txArtist : wyArtist
          result = await (mode === 'album' ? api.getAlbumList(id, page, 40) : api.getSongList(id, page, 40))
        }
      }
      const data = result?.list
      if (Array.isArray(data) && (data.length || page > 1)) {
        if (mode === 'album') return data.map(row => ({ source, type: 'album', id: stableId(row.id), name: row.info?.name || row.name, author: row.info?.author || name, img: row.info?.img || row.img, count: row.count }))
        return data.map(convert).filter(Boolean)
      }
    } catch {}
  }
  if (!id && source === 'wy') {
    const hits = (await searchCatalog(source, type, name)).filter(r => sameName(r.name, name))
    if (hits.length === 1) id = hits[0].id
  }
  if (source === 'wy' && /^\d+$/.test(String(id))) {
    try {
      const url = type === 'album' ? '/api/v1/album/' + id : mode === 'album' ? '/api/artist/albums/' + id : '/api/v1/artist/' + id
      const { body } = await eapiRequest(url, { id, limit: 40, offset: (page - 1) * 40 }).promise
      if (mode === 'album' && body?.hotAlbums) return body.hotAlbums.map(x => wyEntity(x, 'album'))
      const rows = body?.songs || body?.hotSongs
      if (Array.isArray(rows) && rows.length) return page > 1 ? [] : wy.handleResult(rows.map(song => ({ ...song, ar: song.ar || song.artists, al: song.al || song.album, dt: song.dt || song.duration }))).map(convert).filter(Boolean)
    } catch {}
  }
  const sources = sdk[source] ? [source] : Object.keys(sdk)
  const found = await Promise.all(sources.map(s => searchTracks(s, name || item.author, page).catch(() => null)))
  if (found.every(x => !x) && !item.songs?.length) throw Error('Details unavailable')
  const tracks = new Map()
  for (const song of [...(page === 1 ? item.songs || [] : []), ...found.flatMap(x => x || [])]) {
    const hint = songHint(song)
    const match = type === 'album' ? (id && hint.albumId ? String(id) === String(hint.albumId) : sameName(name, song.meta.albumName)) : hint.artists.some(artist => id && artist.id ? artist.id === id : sameArtist(name, artist.name))
    if (match) tracks.set(song.id, song)
  }
  const songs = [...tracks.values()]
  return mode === 'album' ? sources.flatMap(s => bundle(s, 'album', songs.filter(song => song.source === s))) : songs
}
