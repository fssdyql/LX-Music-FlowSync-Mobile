import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { BorderWidths } from '@/theme'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import DorpDownMenu from '@/components/common/DorpDownMenu'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import { MfCatalogContext } from '@/components/MfCatalogContext'
import { createList } from '@/core/list'
import { toast } from '@/utils/tools'
import {
  fetchMfCatalog, getMfCatalogPlatforms, subscribeSessions,
  type CatalogMode, type CatalogPlatform, type CatalogQuery, type CatalogRow, type EntityQuery, type MfEntity, getMfSearchSource,
} from '@/core/engines/runtime'

type Entry = { item: CatalogRow, title: string, key: string, group: string }
const field = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : ''
function entries(rows: CatalogRow[], grouped = false) {
  const unique = new Map<string, Entry>()
  for (const row of rows) {
    const item = grouped ? row.row as CatalogRow : row
    if (!item || typeof item !== 'object') continue
    const title = field(item.title || item.name || item.label) || field(item.id)
    const key = field(item.id) || title
    if (!key || !title || unique.has(key)) continue
    unique.set(key, { item, key, title, group: grouped ? field(row.group) : '' })
  }
  return [...unique.values()]
}

function Action({ label, onPress, disabled }: { label: string, onPress: () => void, disabled?: boolean }) {
  const theme = useTheme()
  return <TouchableOpacity disabled={disabled} onPress={onPress} style={[styles.action, disabled && { opacity: 0.5 }]}>
    <Text size={14} color={theme['c-500']} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>
}

function SavePlaylist({ source, entry }: { source: CatalogPlatform, entry: Entry }) {
  const t = useI18n()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const state = useRef({ live: false, running: false })
  useEffect(() => {
    const current = state.current
    current.live = true
    return () => { current.live = false }
  }, [])
  const collect = async() => {
    const current = state.current
    if (current.running || saved) return
    current.running = true
    setSaving(true)
    try {
      const songs = new Map<string, LX.Music.MusicInfoOnline>()
      for (let page = 1; current.live; page++) {
        const result = await fetchMfCatalog(source, { kind: 'playlist', item: entry.item, page })
        if (!current.live) return
        const size = songs.size
        for (const song of result.songs) songs.set(song.id, song)
        if (result.end) break
        if (songs.size === size || page >= 500) throw Error('Incomplete playlist')
      }
      if (!current.live) return
      if (!songs.size) return toast(t('fs_mf_empty'))
      await createList({ name: entry.title, list: [...songs.values()] })
      if (current.live) { setSaved(true); toast(t('fs_mf_saved')) }
    } catch { if (current.live) toast(t('fs_mf_failed')) } finally {
      current.running = false
      if (current.live) setSaving(false)
    }
  }
  return <Action label={t(saved ? 'collect_success' : saving ? 'fs_mf_loading' : 'collect_songlist')}
    disabled={saving || saved} onPress={() => { void collect() }} />
}

function Tracks({ source, entry, mode }: { source: CatalogPlatform, entry: Entry, mode: CatalogMode | 'album' | 'artist' }) {
  const list = useRef<OnlineListType>(null)
  const state = useRef({ version: 0, page: 0, ids: new Set<string>(), busy: false, end: false })
  const load = async(reset = false) => {
    const s = state.current
    if (!reset && (s.busy || s.end)) return
    if (reset) {
      s.page = 0; s.ids.clear(); s.end = false
      list.current?.setList([], false, false)
    }
    const version = ++s.version
    s.busy = true
    list.current?.setStatus('loading')
    try {
      const result = await fetchMfCatalog(source, { kind: mode === 'charts' ? 'chart' : mode === 'playlists' ? 'playlist' : mode, item: entry.item, page: s.page + 1 })
      if (version !== s.version) return
      const tracks = result.songs.filter(song => !s.ids.has(song.id))
      for (const song of tracks) s.ids.add(song.id)
      s.end = result.end || !tracks.length
      list.current?.setList(tracks, s.page > 0, false)
      s.page++
      list.current?.setStatus(s.end ? 'end' : 'idle')
    } catch {
      if (version === s.version) list.current?.setStatus('error')
    } finally { if (version === s.version) s.busy = false }
  }
  useEffect(() => {
    const s = state.current
    void load(true)
    return () => { s.version++ }
  }, [source.runtimeId, entry, mode])
  return <OnlineList ref={list} onRefresh={() => { void load(true) }} onLoadMore={() => { void load() }} />
}

function ImportForm({ source }: { source: CatalogPlatform }) {
  const t = useI18n()
  const theme = useTheme()
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const live = useRef(false)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const save = async() => {
    if (busy || !link.trim()) return
    setBusy(true)
    try {
      const { songs, title } = await fetchMfCatalog(source, { kind: 'import', page: 1, link: link.trim() })
      if (!live.current) return
      if (!songs.length) return toast(t('fs_mf_empty'))
      await createList({ name: title || source.label + ' · ' + songs[0].name, list: songs })
      if (live.current) { setLink(''); toast(t('fs_mf_saved')) }
    } catch { if (live.current) toast(t('fs_mf_failed')) } finally { if (live.current) setBusy(false) }
  }
  return <View style={styles.row}>
    <TextInput value={link} editable={!busy} autoCapitalize="none" autoCorrect={false} placeholder={t('fs_mf_link')}
      style={[styles.input, { color: theme['c-font'], borderColor: theme['c-border-background'] }]}
      placeholderTextColor={theme['c-font-label']} onChangeText={setLink} onSubmitEditing={() => { void save() }} />
    <Action label={t(busy ? 'fs_mf_loading' : 'fs_mf_import')} disabled={busy || !link.trim()} onPress={() => { void save() }} />
  </View>
}

type BrowseProps = { source: CatalogPlatform, onOpen: (entry: Entry) => void } & (
  | { mode: CatalogMode }
  | { mode: 'search', type: MfEntity, keyword: string }
  | { mode: 'artistAlbums', artist: Entry }
)

function Browse(props: BrowseProps) {
  const { source, mode, onOpen } = props
  const theme = useTheme()
  const t = useI18n()
  const [tags, setTags] = useState<Entry[]>([])
  const [tag, setTag] = useState<Entry>()
  const [tagsReady, setTagsReady] = useState(mode !== 'playlists' || !source.hasTags)
  const [rows, setRows] = useState<Entry[]>([])
  const [status, setStatus] = useState<'loading' | 'idle' | 'error' | 'end'>('loading')
  const request = useRef({ version: 0, page: 0, busy: false, end: false, keys: new Set<string>() })
  const load = async(reset = false) => {
    const state = request.current
    if (!reset && (state.busy || state.end)) return
    const version = ++state.version
    state.busy = true
    if (reset) { state.page = 0; state.keys.clear(); state.end = false; setRows([]) }
    setStatus('loading')
    try {
      const page = state.page + 1
      const query: CatalogQuery | EntityQuery = props.mode === 'search'
        ? { kind: 'search', type: props.type, text: props.keyword, page }
        : props.mode === 'artistAlbums'
          ? { kind: 'artistAlbums', item: props.artist.item, page }
          : { kind: props.mode, page, item: tag?.item }
      const result = await fetchMfCatalog(source, query)
      if (state.version !== version) return
      const incoming = entries(result.rows, mode === 'charts').filter(row => !state.keys.has(row.key))
      for (const row of incoming) state.keys.add(row.key)
      state.page++
      state.end = result.end || !incoming.length
      setRows(old => reset ? incoming : [...old, ...incoming])
      setStatus(state.end ? 'end' : 'idle')
    } catch { if (state.version === version) setStatus('error') } finally { if (state.version === version) state.busy = false }
  }
  useEffect(() => {
    if (mode !== 'playlists' || !source.hasTags) return
    let live = true
    void fetchMfCatalog(source, { kind: 'tags', page: 1 }).then(result => {
      if (!live) return
      const options = entries(result.rows)
      setTags(options)
      setTag(options[0])
    }).catch(() => {}).finally(() => { if (live) setTagsReady(true) })
    return () => { live = false }
  }, [source.runtimeId, mode])
  useEffect(() => {
    if (!tagsReady) return
    const state = request.current
    void load(true)
    return () => { state.version++ }
  }, [source.runtimeId, tag, mode, tagsReady])
  return <View style={styles.fill}>
    {!!tags.length && <View><ScrollView horizontal showsHorizontalScrollIndicator={false}>
      {tags.map(item => <Action key={item.key} label={item.title} disabled={tag === item} onPress={() => setTag(item)} />)}
    </ScrollView></View>}
    <FlatList data={rows} keyExtractor={item => item.key} onRefresh={() => { void load(true) }} refreshing={false}
      onEndReachedThreshold={0.4} onEndReached={() => { if (status === 'idle') void load() }}
      renderItem={({ item }) => {
        const artwork = field(item.item.artwork || item.item.avatar || item.item.coverImgUrl || item.item.picUrl)
        const subtitle = item.group || field(item.item.artist || item.item.description || item.item.author)
        return <TouchableOpacity onPress={() => onOpen(item)} activeOpacity={0.55} style={styles.item}>
          {!!artwork && <Image url={artwork} style={styles.cover} />}
          <View style={styles.fill}>
            <Text numberOfLines={1} size={15}>{item.title}</Text>
            {!!subtitle && <Text numberOfLines={1} color={theme['c-font-label']} size={12}>{subtitle}</Text>}
          </View>
        </TouchableOpacity>
      }}
      ListFooterComponent={<View style={styles.footer}>
        {status === 'loading' ? <ActivityIndicator color={theme['c-500']} /> : status === 'end'
          ? !rows.length && <Text color={theme['c-font-label']}>{t('fs_mf_empty')}</Text>
          : <Action label={t(status === 'error' ? 'fs_mf_retry' : 'fs_mf_more')} onPress={() => { void load() }} />}
      </View>} />
  </View>
}

interface MfSearchProps {
  id: string
  type: MfEntity
  keyword: string
}

// A source reload invalidates all rows from its old runtime, even when its display name is unchanged.
export function MfSearchResults({ id, type, keyword }: MfSearchProps) {
  const [source, setSource] = useState(() => getMfSearchSource(id, type))
  useEffect(() => {
    const refresh = () => setSource(getMfSearchSource(id, type))
    const stop = subscribeSessions(refresh)
    refresh()
    return stop
  }, [id, type])
  if (!source || source.id !== id) return null
  return <EntityResults key={JSON.stringify([source.runtimeId, type, keyword])} source={source} type={type} keyword={keyword} />
}

function EntityResults({ source, type, keyword }: Omit<MfSearchProps, 'id'> & { source: CatalogPlatform }) {
  const t = useI18n()
  const theme = useTheme()
  const [entry, open] = useState<Entry>()
  const [album, openAlbum] = useState<Entry>()
  const [albums, showAlbums] = useState(false)
  const [artistQuery, setArtistQuery] = useState('')
  const [artist, setArtist] = useState<Entry>()
  const openArtist = () => {
    if (album) { openAlbum(undefined); showAlbums(false); return }
    if (!entry) return
    const name = field(entry.item.artist || entry.item.singer || entry.item.author).trim()
    if (!name) { toast(t('fs_artist_missing')); return }
    setArtistQuery(name)
  }
  const back = () => {
    if (artist) setArtist(undefined)
    else if (artistQuery) setArtistQuery('')
    else if (album) openAlbum(undefined)
    else { open(undefined); showAlbums(false) }
  }
  return <View style={styles.fill}>
    <View style={entry ? styles.hidden : styles.fill}>
      <Browse source={source} mode="search" type={type} keyword={keyword} onOpen={open} />
    </View>
    {entry && <>
      <View style={[styles.header, { borderBottomColor: theme['c-border-background'] }]}>
        <Action label={t('fs_mf_back')} onPress={back} />
        <View style={styles.fill}><Text size={15} numberOfLines={1}>{artist?.title || artistQuery || album?.title || entry.title}</Text></View>
        {!artistQuery && (album || (type === 'album' && getMfSearchSource(source.id, 'artist'))) && <Action label={t('fs_show_artist')} onPress={openArtist} />}
        {type === 'songlist' && <SavePlaylist key={entry.key} source={source} entry={entry} />}
      </View>
      {artistQuery ? (artist
        ? <Tracks mode="artist" source={source} entry={artist} />
        : <Browse source={source} mode="search" type="artist" keyword={artistQuery} onOpen={setArtist} />
      ) : type === 'artist' ? <>
        <View style={album ? styles.hidden : styles.fill}>
          {source.artistAlbums && <View style={styles.row}>
            <Action label={t('fs_artist_songs')} disabled={!albums} onPress={() => showAlbums(false)} />
            <Action label={t('fs_artist_albums')} disabled={albums} onPress={() => showAlbums(true)} />
          </View>}
          {albums
            ? <Browse mode="artistAlbums" source={source} artist={entry} onOpen={openAlbum} />
            : <Tracks mode="artist" source={source} entry={entry} />}
        </View>
        {album && <Tracks mode="album" source={source} entry={album} />}
      </> : <Tracks mode={type === 'songlist' ? 'playlists' : 'album'} source={source} entry={entry} />}
    </>}
  </View>
}

function Catalog({ source, mode, back, platforms, choose }: {
  source: CatalogPlatform, mode: CatalogMode, back: () => void, platforms: CatalogPlatform[], choose: (p: CatalogPlatform) => void
}) {
  const theme = useTheme()
  const t = useI18n()
  const [entry, open] = useState<Entry>()
  const menus = platforms.map(p => ({ action: p.id, label: p.label + ' · MF' }))
  return <View style={styles.fill}>
    <View style={[styles.header, { borderBottomColor: theme['c-border-background'] }]}>
      <Action label={t('fs_mf_back')} onPress={() => entry ? open(undefined) : back()} />
      <View style={styles.fill}><Text numberOfLines={1}>{entry?.title || ''}</Text></View>
      {entry && mode === 'playlists' && <SavePlaylist key={entry.key} source={source} entry={entry} />}
      <DorpDownMenu menus={menus} activeId={source.id} center fontSize={15} onPress={({ action }) => {
        const selected = platforms.find(p => p.id === action)
        if (selected) choose(selected)
      }}><View style={styles.action}><Text size={15} numberOfLines={1}>{source.label} · MF</Text></View></DorpDownMenu>
    </View>
    <View style={entry ? styles.hidden : styles.fill}>
      {mode === 'playlists' && source.canImport && <ImportForm source={source} />}
      {source.canBrowse && <Browse source={source} mode={mode} onOpen={open} />}
    </View>
    {entry && <Tracks entry={entry} source={source} mode={mode} />}
  </View>
}

export default function MfCatalogPage({ mode, children }: { mode: CatalogMode, children: ReactNode }) {
  const [platforms, update] = useState(() => getMfCatalogPlatforms(mode))
  const [id, select] = useState('')
  useEffect(() => {
    const refresh = () => {
      const next = getMfCatalogPlatforms(mode)
      update(next)
      select(old => next.some(p => p.id === old) ? old : '')
    }
    refresh()
    return subscribeSessions(refresh)
  }, [mode])
  const source = platforms.find(p => p.id === id)
  const choose = (platform: CatalogPlatform) => select(platform.id)
  if (source) return <Catalog key={source.runtimeId} source={source} mode={mode} platforms={platforms} choose={choose} back={() => select('')} />
  return <MfCatalogContext.Provider value={{ platforms, choose }}>{children}</MfCatalogContext.Provider>
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  header: { flexDirection: 'row', alignItems: 'center', height: 38, borderBottomWidth: BorderWidths.normal, zIndex: 2 },
  action: { paddingHorizontal: 12, height: 38, maxWidth: 155, flexShrink: 1, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 15, paddingVertical: 8 },
  input: { flex: 1, paddingHorizontal: 8, paddingVertical: 5, borderBottomWidth: BorderWidths.normal },
  item: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, paddingVertical: 7, minHeight: 52 },
  cover: { width: 48, height: 48, borderRadius: 4, marginRight: 10 },
  footer: { paddingVertical: 18, alignItems: 'center' },
})
