import type { SearchType } from '@/store/search/state'
import { registerDav, revokeDav, bindDav } from './webdavAuth'
import { mfKey, mfQualities, mapMfTrack, type MfPlatform, type MfTrack } from './mfTracks'
import BackgroundTimer from 'react-native-background-timer'
import { destroyRuntime, loadScript, readPluginOptions } from '@/utils/nativeModules/userApi'
import { getUserApiScript, saveMfManifest } from '@/utils/data'
import { action, state } from '@/store/userApi'
import settingState from '@/store/setting/state'
import { isHdTier, parseSelection, resolveProviders, type Provider } from './strategy'
import { wrapMF } from './musicFree'

interface Session {
  id: string
  runtimeId: string
  status: 'loading' | 'ready' | 'failed'
  sources?: LX.UserApi.UserApiSources
  mfPlatform?: string
  mfSearch?: boolean
  mfSearchTypes?: SearchType[]
  mfCatalog?: string[]
  failure?: string
  timer?: number
}
export type ScriptRequest = (runtimeId: string, payload: { source: string, action: string, info: { type: string | null, musicInfo: unknown } }) => Promise<any>
let send: ScriptRequest
let cancel: (runtimeId: string) => void = () => {}
export const bindTransport = (request: ScriptRequest, reset: (runtimeId: string) => void) => {
  send = request
  cancel = reset
}
let sessions: Session[] = []
let generation = 0
const listeners = new Set<() => void>()
export const sourceVersion = () => generation
export const subscribeSessions = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const sourceDescription = (id: string) => {
  const session = sessions.find(x => x.id === id)
  const platforms = Object.entries(session?.sources ?? {}).filter(([, v]) => v.actions?.includes('musicUrl') && Array.isArray(v.qualitys) && v.qualitys.length).map(([platform]) => platform.toUpperCase())
  return { platforms, failure: session?.failure, status: session?.status, searchable: session?.mfSearch === true }
}
export const sourceStatus = (id: string) => sessions.find(item => item.id === id)?.status

export const pluginProviders = (source: LX.OnlineSource, musicInfo: unknown, acceptTxHdAlias = false): Provider[] => {
  return sessions.filter(item => item.status === 'ready' && item.sources?.[source]?.actions.includes('musicUrl')).map(item => ({
    id: item.id,
    qualities: item.sources![source].qualitys,
    getUrl: async type => {
      const result = await send(item.runtimeId, { source, action: 'musicUrl', info: { type, musicInfo } })
      if (!sessions.includes(item)) throw new Error('Source changed')
      const reported = result.data.type
      const equivalent = acceptTxHdAlias && source === 'tx' && isHdTier(type) && isHdTier(reported)
      if (reported && reported !== type && !equivalent) throw new Error('Unexpected quality')
      return result.data.url
    },
  }))
}

const wrappers = (source: string) => {
  const invoke = (name: string, musicInfo: unknown, quality: LX.Quality | null) => {
    const candidates = sessions.filter(s => s.status === 'ready' && s.sources?.[source as LX.Source]?.actions.some(a => a === name))
    const call = async(item: Session, type: LX.Quality | null) => {
      const result = await send(item.runtimeId, { source, action: name, info: { type, musicInfo } })
      if (!sessions.includes(item)) throw new Error('Source changed')
      return result.data
    }
    const run = async() => {
      if (name === 'musicUrl' && quality) {
        const providers: Provider[] = candidates.map(item => ({
          id: item.id,
          qualities: item.sources![source as LX.Source].qualitys,
          getUrl: async q => (await call(item, q)).url,
        }))
        const resolved = await resolveProviders(providers, quality, settingState.setting['common.sourcePlayMode'], () => candidates.some(s => sessions.includes(s)))
        return { url: resolved.url, type: resolved.quality }
      }
      for (const item of candidates) {
        try { return await call(item, quality) } catch {}
      }
      throw new Error('No matching provider')
    }
    return { promise: run(), canceleFn() {} }
  }
  return {
    getMusicUrl: (musicInfo: unknown, quality: LX.Quality | null) => invoke('musicUrl', musicInfo, quality),
    getPic: (musicInfo: unknown) => invoke('pic', musicInfo, null),
    getLyric: (musicInfo: unknown) => invoke('lyric', musicInfo, null),
  }
}

const publish = () => {
  const apis: Record<string, ReturnType<typeof wrappers>> = {}
  const qualityList: LX.QualityList = {}
  for (const item of sessions) {
    if (item.status !== 'ready' || !item.sources) continue
    for (const [key, info] of Object.entries(item.sources)) {
      if (info.type !== 'music' || !Array.isArray(info.actions)) continue
      const source = key as LX.Source
      apis[key] ??= wrappers(key)
      if (!info.actions.includes('musicUrl')) continue
      qualityList[source] = [...new Set([...(qualityList[source] ?? []), ...(info.qualitys ?? [])])]
    }
  }
  global.lx.qualityList = qualityList
  global.lx.apis = apis
  const pending = sessions.some(s => s.status === 'loading')
  const ready = sessions.some(s => s.status === 'ready')
  action.setStatus(ready, pending ? 'initing' : ready ? '' : 'failed')
  if (!pending) {
    // Account playback must stay usable even with zero selected plugins.
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
  }
  global.state_event.apiSourceUpdated(settingState.setting['common.apiSource'])
  for (const listener of listeners) listener()
}

export const markReady = (runtimeId: string, status: boolean, info?: LX.UserApi.UserApiInfo, error?: string) => {
  const item = sessions.find(s => s.runtimeId === runtimeId)
  if (!item || item.status !== 'loading' || !runtimeId) return
  clearTimer(item)
  item.sources = info?.sources
  const record = state.list.find(x => x.id === item.id)
  if (record?.engine === 'mf') {
    const name = info?.mfName || info?.mfPlatform || record.name
    item.mfPlatform = name
    if (status && info && Array.isArray(info.mfFields)) {
      const manifest = { mfPlatform: info.mfPlatform, name, mfName: info.mfName, mfFields: info.mfFields, mfUrl: info.mfUrl,
        author: info.mfAuthor || record.author, version: info.mfVersion || record.version }
      void saveMfManifest(item.id, manifest).then(list => {
        if (list && sessions.includes(item)) action.setUserApiList(list)
      }).catch(() => {})
    }
    item.mfSearch = info?.mfSearch === true
    item.mfSearchTypes = info?.mfSearchTypes
    item.mfCatalog = info?.mfCatalog
  }
  const playable = item.sources && Object.values(item.sources).some(s => s.actions?.includes('musicUrl') && Array.isArray(s.qualitys) && s.qualitys.length)
  item.status = status && playable ? 'ready' : 'failed'
  item.failure = !status ? error || 'fs_load_error' : !playable ? 'fs_no_playable' : undefined
  publish()
}

const clearTimer = (session: Session) => {
  if (session.timer != null) BackgroundTimer.clearTimeout(session.timer)
  session.timer = undefined
}
const dispose = (session: Session) => {
  clearTimer(session)
  if (!session.runtimeId) return
  revokeDav(session.id, session.runtimeId)
  cancel(session.runtimeId)
  destroyRuntime(session.runtimeId)
  session.runtimeId = ''
}
const initialize = (session: Session, item: LX.UserApi.UserApiInfo) => {
  const alive = () => sessions.includes(session) && session.status === 'loading'
  const fail = (failure: string) => {
    if (!alive()) return
    session.status = 'failed'
    session.failure = failure
    dispose(session)
    publish()
  }
  session.timer = BackgroundTimer.setTimeout(() => fail('fs_timeout'), 10000)
  void getUserApiScript(item.id).then(async script => {
    if (!alive()) return
    if (!script) throw new Error('Empty script')
    const values = item.engine === 'mf' && typeof readPluginOptions === 'function' ? await readPluginOptions(item.id) : {}
    if (!alive()) return
    const dav = item.engine === 'mf' && /\brequire\s*\(\s*['"]webdav['"]\s*\)/.test(script) && values.url && values.username && values.password ? values : undefined
    session.runtimeId = loadScript({ ...item, script: item.engine === 'mf' ? wrapMF(script, values) : script }, dav)
    if (dav) registerDav(item.id, session.runtimeId, dav)
  }).catch(() => fail('fs_load_error'))
}

// Selection changes keep existing QuickJS contexts, their requests and initialization deadlines.
export const startSources = (reload: readonly string[] = []) => {
  const config = settingState.setting
  const engine = config['player.engineMode']
  const chosen = parseSelection(config['common.apiSources'], config['common.apiSource'])
  const enabled = chosen.flatMap(id => {
    const item = state.list.find(a => a.id === id)
    return item && (engine === 'both' || !engine || (item.engine ?? 'lx') === engine) ? [item] : []
  })
  const previous = new Map(sessions.map(s => [s.id, s]))
  const additions: Array<[Session, LX.UserApi.UserApiInfo]> = []
  const next = enabled.map(item => {
    const existing = previous.get(item.id)
    if (existing && !reload.includes(item.id)) {
      previous.delete(item.id)
      return existing
    }
    const session: Session = { id: item.id, status: 'loading', runtimeId: '' }
    additions.push([session, item])
    return session
  })
  const changed = generation === 0 || sessions.length !== next.length || next.some((entry, i) => entry !== sessions[i])
  if (!changed) return
  generation++
  sessions = next
  for (const entry of previous.values()) dispose(entry)
  if (global.lx.apiInitPromise[1]) {
    global.lx.apiInitPromise[0] = new Promise(resolve => {
      global.lx.apiInitPromise[1] = false
      global.lx.apiInitPromise[2] = (ok: boolean) => {
        global.lx.apiInitPromise[1] = true
        resolve(ok)
      }
    })
  }
  publish()
  for (const [session, item] of additions) initialize(session, item)
}

const supportsSearch = (s: Session, type: SearchType) => s.status === 'ready' && !!s.mfPlatform && !!s.mfSearch &&
  (s.mfSearchTypes?.includes(type) ?? type === 'music')

export const getMfPlatforms = (type: SearchType = 'music'): MfPlatform[] => sessions.flatMap(s => {
  if (!supportsSearch(s, type)) return []
  const other = sessions.filter(x => x.mfPlatform === s.mfPlatform && supportsSearch(x, type))
  const suffix = other.length > 1 ? ' ' + (other.indexOf(s) + 1) : ''
  return [{ id: mfKey(s.id), label: s.mfPlatform! + suffix }]
})
const mfSession = (id: string) => {
  const item = sessions.find(x => x.id === id && x.status === 'ready' && !!x.mfPlatform)
  if (!item?.sources) throw Error(global.i18n.t('fs_mf_disabled'))
  const source = Object.keys(item.sources).find(s => item.sources?.[s as LX.Source]?.actions.includes('musicUrl')) as LX.OnlineSource | undefined
  if (!source) throw Error(global.i18n.t('fs_no_playable'))
  return { item, source }
}
export type CatalogMode = 'playlists' | 'charts'
export interface CatalogPlatform extends MfPlatform {
  canImport: boolean
  canBrowse: boolean
  hasTags: boolean
  runtimeId: string
  artistAlbums?: boolean
}
export const getMfCatalogPlatforms = (mode: CatalogMode): CatalogPlatform[] => {
  const enabled = sessions.filter(s => s.status === 'ready' && s.mfPlatform &&
    (s.mfCatalog?.includes(mode) || (mode === 'playlists' && s.mfCatalog?.includes('import'))))
  return enabled.map(s => {
    const same = enabled.filter(other => other.mfPlatform === s.mfPlatform)
    return { id: s.id, label: s.mfPlatform! + (same.length > 1 ? ' ' + (same.indexOf(s) + 1) : ''),
      canImport: !!s.mfCatalog?.includes('import'), canBrowse: !!s.mfCatalog?.includes(mode),
      hasTags: !!s.mfCatalog?.includes('tags'), runtimeId: s.runtimeId }
  })
}
export type MfEntity = Exclude<SearchType, 'music'>
export function getMfSearchSource(id: string, type: MfEntity): CatalogPlatform | undefined {
  const session = sessions.find(s => s.id === id && supportsSearch(s, type))
  if (!session) return
  return { id, label: session.mfPlatform!, runtimeId: session.runtimeId, canImport: false, canBrowse: true, hasTags: false,
    artistAlbums: session.mfCatalog?.includes('artistAlbums') }
}

export type CatalogRow = Record<string, unknown>
export interface CatalogQuery {
  kind: CatalogMode | 'playlist' | 'chart' | 'tags' | 'import' | 'album' | 'artist' | 'artistAlbums'
  item?: CatalogRow
  link?: string
  page: number
}
export type EntityQuery = { kind: 'search', type: MfEntity, text: string, page: number }
export async function fetchMfCatalog(platform: CatalogPlatform, query: CatalogQuery | EntityQuery) {
  const { item, source } = mfSession(platform.id)
  const { kind } = query
  const allowed = kind === 'search' ? supportsSearch(item, query.type)
    : kind === 'playlist' ? item.mfCatalog?.includes('playlists') || supportsSearch(item, 'songlist')
    : kind === 'artist' || kind === 'artistAlbums' ? supportsSearch(item, 'artist')
    : kind === 'album' ? supportsSearch(item, 'album') || supportsSearch(item, 'artist')
    : item.mfCatalog?.includes(kind === 'chart' ? 'charts' : kind)
  if (platform.runtimeId !== item.runtimeId || !allowed) throw Error('Source changed')
  const response = await send(item.runtimeId, { source, action: kind === 'search' ? 'mfSearch' : 'mfCatalog', info: { type: null, musicInfo: query } })
  if (!sessions.includes(item) || !Array.isArray(response?.data?.items)) throw Error('Catalog interrupted')
  const rows: CatalogRow[] = response.data.items.filter((row: unknown) => row && typeof row === 'object' && !Array.isArray(row))
  const songs = new Map<string, LX.Music.MusicInfoOnline>()
  if (kind === 'playlist' || kind === 'chart' || kind === 'import' || kind === 'album' || kind === 'artist') {
    for (const row of rows) {
      const track = mapMfTrack(row, item.id, item.mfPlatform!, source)
      if (track) songs.set(track.id, track)
    }
  }
  const title = typeof response.data.title === 'string' ? response.data.title : ''
  return { rows, songs: [...songs.values()], title, end: response.data.isEnd !== false || !rows.length }
}

export async function searchMf(id: string, text: string, page: number) {
  const { item, source } = mfSession(id)
  if (!supportsSearch(item, 'music')) throw Error('Source changed')
  const response = await send(item.runtimeId, { source, action: 'mfSearch', info: { type: null, musicInfo: { text, page } } })
  if (!sessions.includes(item) || !Array.isArray(response?.data?.songs)) throw Error('Search interrupted')
  const unique = new Map<string, LX.Music.MusicInfoOnline>()
  for (const row of response.data.songs) {
    if (!row || typeof row !== 'object') continue
    const song = mapMfTrack(row, item.id, item.mfPlatform!, source)
    if (song) unique.set(song.id, song)
  }
  return { list: [...unique.values()], end: !!response.data.isEnd || !unique.size }
}
export async function resolveMfTrack(track: MfTrack, quality: LX.Quality, exactOnly = false, preference?: 'high' | 'low') {
  const { item, source } = mfSession(track.pluginId)
  const qualities = mfQualities(track.song).filter(q => item.sources![source].qualitys.includes(q))
  const provider: Provider = {
    id: item.id, qualities,
    getUrl: async type => {
      const response = await send(item.runtimeId, { source, action: 'musicUrl', info: { type, musicInfo: { __mfResult: track.song } } })
      if (!sessions.includes(item)) throw new Error('Source changed')
      return response.data.url
    },
  }
  const result = await resolveProviders([provider], quality, 'quality', () => sessions.includes(item), exactOnly,
    preference === 'low' ? [...qualities].reverse() : preference === 'high' ? qualities : undefined)
  if (!sessions.includes(item)) throw Error('Source changed')
  bindDav(track, item.runtimeId, result.url)
  return result
}
