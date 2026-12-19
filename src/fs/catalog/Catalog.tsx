import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { FlatList, Image, TouchableOpacity, View, StyleSheet, useWindowDimensions } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { pop } from '@/navigation/utils'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { HEADER_HEIGHT } from '@/config/constant'
import { createStyle, toast } from '@/utils/tools'
import PageContent from '@/components/PageContent'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import PlayerBar from '@/components/player/PlayerBar'
import type { MusicListType } from '@/screens/Home/Views/Search/MusicList'
import { getDetail, searchCatalog, fromSong, getCatalogImage, albumArtists } from './query'
import { openLibrary } from '../LibraryRoute'
import { SongRows } from './SongRows'

export type Kind = 'artist' | 'album'
export type Entity = { id?: string, name: string, source: string, type: Kind, author?: string, img?: string, count?: number, songs?: LX.Music.MusicInfoOnline[] }
export interface CatalogHandle { show: (song: LX.Music.MusicInfo, kind: Kind) => void }
const keyOf = (row: Entity) => [row.source, row.type, row.id || row.name + ':' + row.author].join(':')
const open = (entries: Entity[], parent?: string) => {
  if (entries.length) openLibrary('catalog', undefined, parent, entries)
}
function usePlatform() {
  const t = useI18n()
  const style = useSettingValue('common.sourceNameType')
  return (id: string) => {
    switch (id) {
      case 'kw': case 'kg': case 'tx': case 'wy': case 'mg': case 'all': return t(('source_' + style + '_' + id) as Parameters<typeof t>[0])
      default: return id
    }
  }
}
function Cover({ entity, big = false }: { entity: Entity, big?: boolean }) {
  const c = useTheme()
  const [url, setUrl] = useState(entity.img || '')
  const [failed, setFailed] = useState('')
  const attempted = useRef(new Set<string>())
  useEffect(() => { attempted.current.clear(); setUrl(entity.img || ''); setFailed('') }, [entity])
  useEffect(() => {
    if (url || (entity.source !== 'kg' && entity.source !== 'kw')) return
    let current = true
    void getCatalogImage(entity, failed).then(image => { if (current && image && !attempted.current.has(image)) setUrl(image) })
    return () => { current = false }
  }, [entity, failed, url])
  const size = scaleSizeW(big ? 76 : 46)
  const round = entity.type === 'artist'
  return <View style={{ width: size, height: size, overflow: 'hidden', borderRadius: round ? size / 2 : 3, backgroundColor: c['c-button-background'], alignItems: 'center', justifyContent: 'center' }}>
    {url ? <Image source={{ uri: url }} key={url} onError={() => { attempted.current.add(url); setFailed(url); setUrl('') }} style={StyleSheet.absoluteFillObject} resizeMode="cover" /> : <Icon name={round ? 'music_time' : 'album'} color={c['c-350']} size={big ? 28 : 21} />}
  </View>
}
function EntityRow({ row, parent }: { row: Entity, parent?: string }) {
  const platform = usePlatform()
  const t = useI18n()
  const theme = useTheme()
  const subtitle = [row.author, platform(row.source), row.count ? row.count + ' ' + t('fs_songs') : ''].filter(Boolean).join(' · ')
  return <TouchableOpacity style={styles.row} onPress={() => open([row], parent)}>
    <Cover entity={row} />
    <View style={styles.nameBlock}><Text size={15} numberOfLines={1}>{row.name}</Text><Text size={12} numberOfLines={1} color={theme['c-350']} style={styles.sub}>{subtitle}</Text></View>
    <Icon name="chevron-right" size={13} color={theme['c-350']} />
  </TouchableOpacity>
}
function EntityList({ load, parent }: { load: (page: number) => Promise<Entity[]>, parent?: string }) {
  const t = useI18n()
  const theme = useTheme()
  const [items, setItems] = useState<Entity[]>([])
  const [status, setStatus] = useState<'idle' | 'busy' | 'end' | 'failed'>('busy')
  const request = useRef({ current: 0, page: 0, loading: false, end: false, rows: new Map<string, Entity>() })
  const fetchPage = async(reset = false) => {
    const ref = request.current
    if (!reset && (ref.loading || ref.end)) return
    const token = ++ref.current
    ref.loading = true
    setStatus('busy')
    try {
      const page = reset ? 1 : ref.page + 1
      const result = await load(page)
      if (ref.current !== token) return
      if (reset) ref.rows.clear()
      const prev = ref.rows.size
      for (const row of result) if (row.name) ref.rows.set(keyOf(row), row)
      ref.page = page
      ref.end = prev === ref.rows.size
      setItems([...ref.rows.values()])
      setStatus(ref.end ? 'end' : 'idle')
    } catch { if (ref.current === token) setStatus('failed') }
    finally { if (ref.current === token) ref.loading = false }
  }
  useEffect(() => {
    const ref = request.current
    void fetchPage(true)
    return () => { ref.current++ }
  }, [])
  return <FlatList style={styles.fill} data={items} keyExtractor={keyOf} renderItem={({ item }) => <EntityRow row={item} parent={parent} />}
    onRefresh={() => { void fetchPage(true) }} refreshing={status === 'busy' && !!items.length && request.current.page === 0}
    onEndReachedThreshold={0.35} onEndReached={() => { if (status === 'idle') void fetchPage() }}
    ListFooterComponent={status === 'end' && items.length ? null : <TouchableOpacity disabled={status === 'end' || status === 'busy'} onPress={() => { void fetchPage() }} style={styles.footer}>
      <Text size={13} color={theme['c-350']}>{t(status === 'busy' ? 'fs_catalog_loading' : status === 'failed' ? 'fs_catalog_failed' : status === 'end' ? 'fs_catalog_empty' : 'fs_catalog_more')}</Text>
    </TouchableOpacity>} />
}
export function CatalogDetail({ initial, componentId }: { initial: Entity[], componentId: string }) {
  const t = useI18n()
  const theme = useTheme()
  const platform = usePlatform()
  const inset = useStatusbarHeight()
  const { height } = useWindowDimensions()
  const [albums, setAlbums] = useState(false)
  const entity = initial.length === 1 ? initial[0] : undefined
  const artist = entity?.type === 'artist'
  const [opening, setOpening] = useState(false)
  const showArtist = async() => {
    if (!entity || artist || opening) return
    setOpening(true)
    try {
      let entries: Entity[] = albumArtists(entity)
      if (!entries.length) entries = albumArtists(entity, await getDetail(entity, 'song', 1))
      if (entries.length) open(entries, componentId)
      else toast(t('fs_artist_missing'))
    } catch { toast(t('fs_artist_missing')) } finally { setOpening(false) }
  }
  return <PageContent>
    <View style={[styles.fill, { paddingTop: inset }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} accessibilityLabel={t('fs_return')} onPress={() => { void pop(componentId) }}><Icon name="chevron-left" size={18} /></TouchableOpacity>
        <Text size={16} numberOfLines={1} style={styles.title}>{!entity ? t('fs_choose_artist') : artist ? t('fs_catalog_artist') : t('fs_catalog_album')}</Text>
        <View style={styles.back} />
      </View>
      {!entity ? <FlatList style={styles.fill} data={initial} keyExtractor={keyOf} renderItem={({ item }) => <EntityRow row={item} parent={componentId} />} /> : <>
        <View style={[styles.row, { paddingVertical: height < 440 ? 4 : 13 }]}>
          <Cover entity={entity} big={height >= 440} />
          <View style={styles.nameBlock}>
            <Text size={17} numberOfLines={2}>{entity.name}</Text>
            <Text color={theme['c-350']} size={13} numberOfLines={1} style={styles.sub}>{[entity.author, platform(entity.source), entity.count ? entity.count + ' ' + t('fs_songs') : ''].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        <View style={[styles.tabs, { borderBottomColor: theme['c-border-background'] }]}>
          {(artist ? [t('fs_artist_songs'), t('fs_artist_albums')] : [t('fs_album_tracks'), t('fs_show_artist')]).map((title, i) => {
            const active = i === Number(albums)
            return <TouchableOpacity key={title} disabled={!artist && i === 1 && opening} onPress={() => { if (!artist && i === 1) void showArtist(); else setAlbums(i === 1) }} style={[styles.tab, { borderBottomColor: active ? theme['c-primary'] : 'transparent' }]}>
              <Text size={14} color={active ? theme['c-primary-font'] : theme['c-font']}>{title}</Text>
            </TouchableOpacity>
          })}
        </View>
        {albums ? <EntityList parent={componentId} load={async page => getDetail(entity, 'album', page)} /> : <SongRows entity={entity} />}
      </>}
    </View>
    <PlayerBar />
  </PageContent>
}
// Preserve the song menu handle while presenting the detail as a native navigation screen.
export const CatalogModal = forwardRef<CatalogHandle>((_, ref) => {
  useImperativeHandle(ref, () => ({ show(song, kind) {
    const rows: Entity[] = fromSong(song, kind)
    open(rows.map(row => ({ ...row, img: row.img || (kind === 'album' ? song.meta.picUrl || undefined : undefined) })))
  } }), [])
  return null
})
export const CatalogResults = forwardRef<MusicListType, { type: string }>(({ type }, ref) => {
  const [search, setSearch] = useState({ keyword: '', source: '', revision: 0 })
  useImperativeHandle(ref, () => ({ loadList(keyword, source) { setSearch(prev => ({ keyword, source, revision: prev.revision + 1 })) } }), [])
  return search.keyword ? <EntityList key={search.revision} load={async page => searchCatalog(search.source, type === 'album' ? 'album' : 'artist', search.keyword, page)} /> : null
})
const styles = createStyle({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', height: scaleSizeH(HEADER_HEIGHT) },
  back: { width: scaleSizeH(HEADER_HEIGHT), height: '100%', justifyContent: 'center', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, paddingVertical: 8 },
  nameBlock: { flex: 1, marginHorizontal: 12 },
  sub: { marginTop: 5 },
  tabs: { flexDirection: 'row', paddingHorizontal: 15, borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { paddingVertical: 9, borderBottomWidth: 2, marginRight: 26 },
  footer: { alignItems: 'center', padding: 18 },
})
