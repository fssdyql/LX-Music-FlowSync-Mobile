// Run CommonJS plugins inside the per-source QuickJS context. Only the bridge's
// HTTP and utility primitives are visible, never RN modules or account state.
export const wrapMF = (script: string, values: Record<string, string> = {}): string => `;(function () {
  const modules = globalThis.__fsMFModules || {}
  const Buffer = modules.buffer && modules.buffer.Buffer
  const global = globalThis
  // Parcel/UMD libraries detect a browser global. Use only this plugin's QuickJS realm.
  const window = globalThis
  const self = globalThis
  for (const alias of ['window', 'self', 'global']) {
    if (!(alias in globalThis)) Object.defineProperty(globalThis, alias, { value: globalThis, enumerable: false })
  }
  const qs = {
    stringify(obj) {
      return Object.keys(obj || {}).filter(k => obj[k] != null).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(String(obj[k]))).join('&')
    },
    parse(value) {
      const result = Object.create(null)
      for (const pair of String(value).replace(/^\\?/, '').split('&')) {
        const eq = pair.indexOf('=')
        if (eq >= 0) result[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1))
      }
      return result
    },
  }
  function createAxios(defaults) {
    const request = (input, opts) => new Promise((resolve, reject) => {
      const config = Object.assign({}, defaults, typeof input === 'string' ? { ...opts, url: input } : input)
      let url = config.url
      if (config.baseURL && !/^https?:/i.test(url)) url = config.baseURL.replace(/\\/$/, '') + '/' + url.replace(/^\\//, '')
      if (config.params) url += (url.includes('?') ? '&' : '?') + qs.stringify(config.params)
      const headers = Object.assign({}, defaults.headers, config.headers)
      lx.request(url, { method: String(config.method || 'GET').toUpperCase(), headers, body: config.data, timeout: config.timeout || 10000 }, (err, resp) => {
        if (err) return reject(err)
        const result = { data: resp.body, headers: resp.headers, status: resp.statusCode, statusText: resp.statusMessage, config }
        if (config.validateStatus ? !config.validateStatus(result.status) : result.status < 200 || result.status >= 300) {
          const failure = new Error('HTTP ' + result.status)
          failure.response = result
          reject(failure)
        } else resolve(result)
      })
    })
    request.create = config => createAxios({ ...defaults, ...config })
    request.request = request
    request.defaults = defaults
    request.default = request
    for (const method of ['get', 'head', 'delete']) request[method] = (url, opts) => request({ ...opts, method, url })
    for (const method of ['post', 'put', 'patch']) request[method] = (url, data, opts) => request({ ...opts, method, url, data })
    return request
  }
  const axios = createAxios({})
  const require = name => {
    if (Object.prototype.hasOwnProperty.call(modules, name)) return modules[name]
    if (name === 'cheerio/slim' && modules.cheerio) return modules.cheerio
    if (name.startsWith('crypto-js/') && modules['crypto-js']) {
      const key = name.slice(10).replace(/-/g, '').toLowerCase()
      const crypto = modules['crypto-js']
      const member = Object.keys(crypto).find(k => k.toLowerCase() === key)
      if (member) return crypto[member]
    }
    switch (name) {
      case 'axios': return axios
      case 'qs': case 'querystring': return qs
      case 'he': return { decode: s => String(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'") }
      default: throw new Error('Unsupported MusicFree dependency: ' + name)
    }
  }
  const env = { platform: 'android', os: 'android', version: '0.1.2', appVersion: '0.1.2', lang: 'zh-CN', getUserVariables: () => JSON.parse(${JSON.stringify(JSON.stringify(values))}) }
  Object.defineProperty(globalThis, 'getUserVariables', { value: env.getUserVariables, configurable: true })
  const process = { platform: 'android', env }
  const instantiate = () => {
    const module = { exports: {} }
    ;(function(module, exports, require, env, getUserVariables, __musicfree_require) {
${script}
    })(module, module.exports, require, env, env.getUserVariables, require)
    return module.exports.default || module.exports
  }
  const plugin = instantiate()
  const resolveMedia = typeof plugin.getMediaSource === 'function'
  const levels = { '128k': 'low', '320k': 'standard', flac: 'high', flac24bit: 'super' }
  const sources = {}
  const aliases = { kw: /酷我|kuwo|^kw$/i, kg: /酷狗|kugou|^kg$/i, wy: /网易|netease|^wy$/i, tx: /QQ|腾讯|^tx$/i, mg: /咪咕|migu|^mg$/i }
  const platform = String(plugin.platform || '').trim()
  // MusicFree renamed the sheet APIs to playlist APIs. Advertise complete flows only.
const method = (...names) => {
  const name = names.find(key => typeof plugin[key] === 'function')
  return name ? plugin[name].bind(plugin) : null
}
const recommended = method('getRecommendPlaylistsByTag', 'getRecommendSheetsByTag')
const playlist = method('getPlaylistInfo', 'getMusicSheetInfo')
const tags = method('getRecommendPlaylistTags', 'getRecommendSheetTags', 'getRecommendTags')
const importList = method('importPlaylist', 'importMusicSheet')
const charts = method('getTopLists')
const chart = method('getTopListDetail')
const albumInfo = method('getAlbumInfo')
const artistWorks = method('getArtistWorks')
const declaredSearch = plugin.supportedSearchType ?? plugin.supportedSearchTypes
const searchTypes = ['music', 'songlist', 'album', 'artist']
const mfSearchTypes = typeof plugin.search !== 'function' ? [] : !Array.isArray(declaredSearch)
  ? searchTypes : searchTypes.filter(type => type === 'songlist'
    ? declaredSearch.includes('playlist') || declaredSearch.includes('sheet') || declaredSearch.includes('songlist')
    : declaredSearch.includes(type))
let playlistDialect = Array.isArray(declaredSearch)
  ? (declaredSearch.includes('sheet') ? 'sheet' : declaredSearch.includes('playlist') ? 'playlist' : 'songlist') : null
async function searchPage(query) {
  const type = query.type || 'music'
  if (!mfSearchTypes.includes(type)) throw new Error('MusicFree: unsupported search type')
  const searcher = plugin.cacheControl === 'no-cache' && plugin.platform === 'WebDAV' ? instantiate() : plugin
  async function request(wireType) {
    const raw = await searcher.search(query.text, query.page, wireType)
    const rows = Array.isArray(raw) ? raw : raw && (raw.data || raw.list)
    if (!Array.isArray(rows)) throw new Error('MusicFree: invalid search response')
    const items = rows.filter(row => row && typeof row === 'object' && row.id != null && String(row.id).trim())
    // Older plugins may silently run a song search when they do not know the category.
    const songsOnly = type !== 'music' && items.length && items.every(row =>
      ('duration' in row || (type === 'songlist' && 'album' in row)) &&
      !('worksNum' in row || 'playCount' in row || 'musicList' in row))
    return { items: songsOnly ? [] : items, isEnd: !!songsOnly || !items.length || (type === 'music' ? !!raw.isEnd : raw.isEnd !== false) }
  }
  if (type !== 'songlist') return request(type)
  if (playlistDialect) return request(playlistDialect)
  // Probe only undeclared legacy plugins. Remember the first dialect with valid hits.
  let first, failure
  try { first = await request('playlist') } catch (error) { failure = error }
  if (first && first.items.length) { playlistDialect = 'playlist'; return first }
  try {
    const second = await request('sheet')
    if (second.items.length) { playlistDialect = 'sheet'; return second }
    if (!first && !failure) return second
  } catch (error) { if (!first) throw failure || error }
  if (!first) throw failure
  return first
}
function embeddedList(item) {
  if (!item || !Array.isArray(item.musicList)) throw new Error('MusicFree: no track list')
  return { musicList: item.musicList, isEnd: true }
}
const mfCatalog = []
if (recommended && playlist) mfCatalog.push('playlists')
if (tags && recommended && playlist) mfCatalog.push('tags')
if (charts && chart) mfCatalog.push('charts')
if (importList) mfCatalog.push('import')
if (artistWorks && mfSearchTypes.includes('artist')) mfCatalog.push('artistAlbums')
if (!resolveMedia && !mfCatalog.length && !mfSearchTypes.length) throw new Error('MusicFree: getMediaSource is missing')
async function catalog(query) {
  const { kind, page, item, link } = query
  let result
  switch (kind) {
    case 'tags': {
      const data = await tags()
      const groups = Array.isArray(data) ? data : data && data.data || []
      const items = Array.isArray(data && data.pinned) ? data.pinned.slice() : []
      for (const group of groups) {
        const values = group && (group.data || group.tags)
        if (Array.isArray(values)) items.push(...values)
        else if (group) items.push(group)
      }
      return { items, isEnd: true }
    }
    case 'charts': {
      const groups = await charts()
      if (!Array.isArray(groups)) throw new Error('Invalid charts')
      const items = []
      for (const group of groups) {
        if (!group) continue
        if (Array.isArray(group.data)) {
          for (const row of group.data) items.push({ row, group: group.title || group.name || '' })
        } else items.push({ row: group })
      }
      return { items, isEnd: true }
    }
    case 'playlists': result = await recommended(item || {}, page); break
    case 'playlist': result = playlist ? await playlist(item, page) : embeddedList(item); break
    case 'album': result = albumInfo ? await albumInfo(item, page) : embeddedList(item); break
    case 'artist': result = artistWorks ? await artistWorks(item, page, 'music') : embeddedList(item); break
    case 'artistAlbums': result = await artistWorks(item, page, 'album'); break
    case 'chart': result = await chart(item, page); break
    case 'import': result = await importList(link); break
    default: throw new Error('Unsupported catalog operation')
  }
  const items = Array.isArray(result) ? result : result && (result.musicList || result.data || result.list)
  if (!Array.isArray(items)) throw new Error('Invalid playlist')
  const meta = result.playlistItem || result.sheetItem || result.albumItem || result.topListItem || result
  return { items, title: meta.title || meta.name || '', isEnd: kind === 'import' || result.isEnd !== false || !items.length }
}
const mfFields = []
  for (const field of Array.isArray(plugin.userVariables) ? plugin.userVariables : []) {
    if (!field || typeof field.key !== 'string' || !field.key.trim() || field.key.length > 128 || ['__proto__','constructor','prototype'].includes(field.key) || mfFields.some(x => x.key === field.key)) continue
    mfFields.push({ key: field.key, name: String(field.name || field.key).slice(0, 100), hint: String(field.hint || '').slice(0, 200), type: field.type === 'password' ? 'password' : 'text' })
    if (mfFields.length >= 40) break
  }
  const matches = Object.keys(aliases).filter(id => aliases[id].test(platform))
  for (const id of matches.length ? matches : resolveMedia ? Object.keys(aliases) : ['wy']) sources[id] = { name: platform || id, type: 'music', actions: ['musicUrl'], qualitys: Object.keys(levels) }
  const normalize = value => String(value || '').replace(/[\\s._()-]/g, '').toLowerCase()
  const candidates = new Map()
  async function toMF(info, source) {
    const id = info.songmid || info.id || info.hash
    const base = { ...info, id, title: info.name, artist: info.singer, album: info.albumName, artwork: info.img, platform, duration: String(info.interval || '').split(':').reduce((d, n) => d * 60 + Number(n), 0) }
    if (!mfSearchTypes.includes('music')) return base
    const key = source + ':' + id + ':' + info.name
    if (candidates.has(key)) return candidates.get(key)
    let response
    try {
      response = await plugin.search([info.name, info.singer].filter(Boolean).join(' '), 1, 'music')
    } catch (error) {
      if (matches.includes(source)) return base
      throw error
    }
    const list = Array.isArray(response) ? response : (response && response.data) || []
    const selected = list.find(row => String(row.id) === String(id) && normalize(row.title) === normalize(info.name)) || list.find(row => {
      if (normalize(row.title) !== normalize(info.name)) return false
      const singer = normalize(info.singer), artist = normalize(row.artist)
      return singer && artist && (singer.includes(artist) || artist.includes(singer))
    })
    if (!selected && !matches.includes(source)) throw new Error('MusicFree: no matching song')
    if (candidates.size >= 50) candidates.clear()
    candidates.set(key, selected || base)
    return selected || base
  }
  lx.on(lx.EVENT_NAMES.request, async ({ source, action, info }) => {
    if (action === 'mfCatalog') return catalog(info.musicInfo)
    if (action === 'mfSearch') {
      const query = info.musicInfo
      const result = await searchPage(query)
      return !query.type || query.type === 'music' ? { songs: result.items, isEnd: result.isEnd } : result
    }
    if (action !== 'musicUrl') throw new Error('MusicFree: unsupported action')
    if (!resolveMedia && !info.musicInfo.__mfResult) throw new Error('MusicFree: no resolver')
    const song = info.musicInfo.__mfResult || await toMF(info.musicInfo, source)
    const quality = levels[info.type]
    if (!quality) throw new Error('MusicFree: unsupported quality')
    // Catalog plugins can supply embedded sources instead of a separate resolver.
    const embedded = song.qualities && song.qualities[quality]
    const fallback = quality === 'standard' ? (song.source || song.url) : null
    const result = resolveMedia ? await plugin.getMediaSource(song, quality) : embedded || fallback
    if (result && typeof result.quality === 'string' && Object.values(levels).includes(result.quality) && result.quality !== quality) {
      throw new Error('MusicFree: requested quality unavailable')
    }
    if (typeof result === 'string') return result
    if (!result || !result.url) throw new Error('MusicFree: empty URL')
    return result.url
  })
  lx.send(lx.EVENT_NAMES.inited, { status: true, sources, mfName: String(plugin.name || plugin.displayName || '').trim(), mfVersion: String(plugin.version || ''), mfAuthor: String(plugin.author || ''), mfUrl: String(plugin.srcUrl || plugin.updateUrl || ''), mfFields: mfFields, mfPlatform: platform, mfCatalog, mfSearchTypes, mfSearch: mfSearchTypes.length > 0 })
})()`
