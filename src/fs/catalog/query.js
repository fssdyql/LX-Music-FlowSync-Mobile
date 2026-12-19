import { httpFetch } from '@/utils/request'
import kwPic from '@/utils/musicSdk/kw/pic'
import kgPic from '@/utils/musicSdk/kg/pic'
import { firstImage, cachedImage } from './artwork'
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
import { decodeName, toNewMusicInfo } from '@/utils'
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
      if (!map.has(key)) map.set(key, { id: option.id || '', name: option.name, type, source, author: type === 'album' ? song.singer : '', img: '', songs: [] })
      const entity = map.get(key)
      if (!entity.img) entity.img = type === 'artist'
        ? firstImage(source, type, option.img, song.meta.artistPic, source !== 'kw' && source !== 'kg' ? song.meta.picUrl : '')
        : firstImage(source, type, song.meta.picUrl)
      map.get(key).songs.push(song)
    }
  }
  return [...map.values()]
}
// Album and artist searches use their own images. Older provider responses may only have songs.
export function providerEntities(source, type, raw) {
  const album = type === 'album'
  const rows = source === 'kw'
    ? (album ? raw?.albumlist : raw?.artistlist) ?? raw?.abslist
    : Array.isArray(raw?.data) ? raw.data : raw?.data?.info ?? raw?.data?.lists
  if (!Array.isArray(rows)) return []
  const clean = text => typeof text === 'string' ? (source === 'kw' ? decodeName(text) : text).replace(/<[^>]*>/g, '').trim() : ''
  const items = []
  for (const row of rows.flat()) {
    if (!row) continue
    const title = album ? row.albumname ?? row.albumName ?? row.album_name ?? row.ALBUM ?? row.album : row.singername ?? row.singerName ?? row.singer_name ?? row.ARTIST ?? row.artistname ?? row.artistName ?? row.artist
    const name = clean(title) || clean(row.name ?? row.title ?? row.NAME)
    if (!name) continue
    const id = stableId(album ? row.albumid ?? row.albumId ?? row.ALBUMID ?? row.album_id : row.artistid ?? row.singerid ?? row.singerId ?? row.ARTISTID ?? row.artistId) || stableId(row.id)
    const artists = album ? artistsOf(row, row.author || row.artistname || row.artist_name || '').map(a => ({ ...a, name: clean(a.name) })) : []
    const author = artists.map(artist => artist.name).join('、')
    const img = firstImage(source, type, row.hts_img, row.hts_PICPATH, row.imgItems?.[0]?.img, row.albumImgs?.[0]?.img, row.picUrl, row.imgurl, row.artwork, row.avatar, row.cover, row.img, row.pic, row.PICPATH, row.art_pic, row.sizable_cover, row.web_artistpic_short, row.web_albumpic_short)
    items.push({ source, type, id, name, author, artists, img, count: Number(row.songcount || row.songnum || row.song_count) || 0 })
  }
  return items
}

async function providerSearch(source, type, name, page) {
  const q = encodeURIComponent(name)
  const endpoint = source === 'kw'
    ? 'https://search.kuwo.cn/r.s?client=kt&encoding=utf8&rformat=json&all=' + q + '&ft=' + type + '&pn=' + (page - 1) + '&rn=30'
    : 'https://mobiles.kugou.com/api/v3/search/' + (type === 'artist' ? 'singer' : 'album') + '?format=json&keyword=' + q + '&page=' + page + '&pagesize=30'
  const { body } = await httpFetch(endpoint).promise
  return providerEntities(source, type, typeof body === 'string' ? JSON.parse(body) : body)
}

async function query(source, type, keyword, page) {
  if (source === 'kw' || source === 'kg') {
    const items = await providerSearch(source, type, keyword, page).catch(() => [])
    if (items.length) return items
  }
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
  if (type === 'album') return [{ source, name: song.meta.albumName || '', author: song.singer, id: hint.albumId, type, img: firstImage(source, type, song.meta.picUrl), artists: hint.artists, artworkSong: song }]
  const names = hint.artists?.length ? hint.artists : String(song.singer).split(/[、&/]/).map(name => ({ name: name.trim() }))
  return names.filter(x => x.name).map(x => ({ source, type, name: x.name, id: stableId(x.id), author: '', img: firstImage(source, type, x.img, song.meta?.artistPic), artworkSong: song }))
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
        if (mode === 'album') return data.map(row => ({ source, type: 'album', id: stableId(row.id || row.album_id), name: row.info?.name || row.name, author: row.info?.author || name, img: firstImage(source, 'album', row.info?.img, row.img), count: row.count }))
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

export function albumArtists(item, songs = []) {
  const entries = new Map()
  const add = artist => {
    const name = String(artist.name || '').trim()
    if (!name) return
    const key = name.toLowerCase()
    const id = stableId(artist.id)
    if (!entries.has(key) || id) entries.set(key, { type: 'artist', source: item.source, name, id, img: artist.img || '' })
  }
  const known = item.artists?.length ? item.artists : artistsOf({}, item.author)
  known.forEach(add)
  for (const song of [...(item.songs || []), ...songs]) {
    for (const artist of songHint(song).artists) {
      if (!known.length || known.some(other => sameArtist(other.name, artist.name))) add(artist)
    }
  }
  return [...entries.values()]
}

const lookupPortrait = async ({ source, name, id }) => {
  if (source === 'kg' && /^\d+$/.test(id || '')) {
    const data = await kgArtist.getSingerInfo(id).catch(() => null)
    const image = firstImage(source, 'artist', data?.info?.img)
    if (image) return image
  }
  if (!name) return ''
  const rows = await providerSearch(source, 'artist', name, 1)
  const match = rows.find(row => id && row.id === String(id)) || rows.find(row => sameArtist(name, row.name))
  return match?.img || ''
}

export async function getCatalogImage(item, rejected = '') {
  const { source, type, id, name } = item
  const key = [source, type, id || name, id ? '' : item.author || '', rejected].join(':')
  return cachedImage(key, async () => {
    const song = item.artworkSong || item.songs?.[0]
    const unique = (...fields) => fields.map(value => firstImage(source, type, value)).find(url => url && url !== rejected) || ''
    if (type === 'artist' && (source === 'kw' || source === 'kg')) {
      const portrait = await lookupPortrait(item).catch(() => '')
      if (portrait && portrait !== rejected) return portrait
    }
    if (type === 'album' && id && (source === 'kw' || source === 'kg')) {
      const album = await (source === 'kw' ? kwAlbum.getAlbumListDetail(id, 1) : kgAlbum.getAlbumInfo(id)).catch(() => null)
      const cover = unique(album?.info?.img, album?.image)
      if (cover) return cover
    }
    if (type === 'album' && name && (source === 'kw' || source === 'kg')) {
      const rows = await providerSearch(source, type, name, 1).catch(() => [])
      const match = rows.find(row => id && row.id === String(id)) || rows.find(row => sameName(name, row.name) && (!item.author || !row.author || sameArtist(row.author, item.author)))
      const cover = unique(match?.img)
      if (cover) return cover
    }
    const fallback = unique(song?.meta?.picUrl)
    if (fallback) return fallback
    if (source === 'kw' && song?.meta?.songId) return unique(await kwPic.getPic({ songmid: song.meta.songId }))
    if (source === 'kg' && song?.meta?.hash) return unique(await kgPic.getPic({ ...song.meta, name: song.name, singer: song.singer, songmid: String(song.meta.songId || '') }))
    return ''
  })
}
