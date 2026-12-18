import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { SearchType } from '@/store/search/state'
import MusicList, { type MusicListType } from './MusicList'
import BlankView, { type BlankViewType } from './BlankView'
import SonglistList from './SonglistList'
import { CatalogResults } from '@/fs/catalog/Catalog'
import { isMf, type SearchPlatform } from './HeaderBar/MfSelector'
import MfList from './MfList'
interface Selection { text: string, source: SearchPlatform, type: SearchType }
export interface ListType { loadList: (text: string, source: SearchPlatform, type: SearchType) => void }
export default forwardRef<ListType, { onSearch: (keyword: string) => void }>(({ onSearch }, ref) => {
  const [query, setQuery] = useState<Selection>({ text: '', source: 'kw', type: 'music' })
  const listRef = useRef<MusicListType>(null)
  const blankViewRef = useRef<BlankViewType>(null)
  useImperativeHandle(ref, () => ({ loadList(text, source, type) { setQuery({ text, source, type }) } }), [])
  useEffect(() => {
    if (!query.text) blankViewRef.current?.show(isMf(query.source) ? 'all' : query.source)
    else if (!isMf(query.source)) listRef.current?.loadList(query.text, query.source)
  }, [query])
  if (!query.text) return <BlankView ref={blankViewRef} onSearch={onSearch} />
  if (isMf(query.source)) return <MfList key={query.source} keyword={query.text} source={query.source} />
  if (query.type === 'songlist') return <SonglistList ref={listRef} />
  if (query.type === 'artist' || query.type === 'album') return <CatalogResults key={query.type} type={query.type} ref={listRef} />
  return <MusicList ref={listRef} />
})
