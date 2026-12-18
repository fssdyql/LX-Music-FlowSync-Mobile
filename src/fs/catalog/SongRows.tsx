import { mergeSongPage } from './songPage'
import { useEffect, useRef } from 'react'
import type { Entity } from './Catalog'
import { getDetail } from './query'
import type { OnlineListType } from '@/components/OnlineList'

export function SongRows({ entity }: { entity: Entity }) {
  // Resolve lazily because the shared list also contains the catalog menu action.
  const OnlineList = require('@/components/OnlineList').default as typeof import('@/components/OnlineList').default
  const ref = useRef<OnlineListType>(null)
  const loader = useRef({ token: 0, page: 0, busy: false, end: false, rows: [] as LX.Music.MusicInfoOnline[] })
  const load = async(reset = false) => {
    const state = loader.current
    if (!reset && (state.busy || state.end)) return
    const token = ++state.token
    state.busy = true
    const page = reset ? 1 : state.page + 1
    ref.current?.setStatus(reset && state.page ? 'refreshing' : 'loading')
    try {
      const result: LX.Music.MusicInfoOnline[] = await getDetail(entity, 'song', page)
      if (state.token !== token) return
      const merged = mergeSongPage(state.rows, result, reset, entity.count)
      state.page = page
      state.end = merged.end
      if (reset || merged.rows !== state.rows) {
        state.rows = merged.rows
        ref.current?.setList(merged.rows, !reset, entity.source === 'all')
      }
      ref.current?.setStatus(state.end ? 'end' : 'idle')
    } catch { if (state.token === token) ref.current?.setStatus('error') }
    finally { if (state.token === token) state.busy = false }
  }
  useEffect(() => {
    const state = loader.current
    void load(true)
    return () => { state.token++ }
  }, [entity])
  return <OnlineList ref={ref} onRefresh={() => { void load(true) }} onLoadMore={() => { void load() }} />
}
