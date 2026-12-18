import { useEffect, useRef } from 'react'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import { searchMf } from '@/core/engines/runtime'
import { pluginId } from '@/core/engines/mfTracks'

export default function MfList({ keyword, source }: { keyword: string, source: string }) {
  const ref = useRef<OnlineListType>(null)
  const loader = useRef({ page: 0, busy: false, end: false, version: 0, ids: new Set<string>() })
  const load = async(reset = false) => {
    const state = loader.current
    if (!reset && (state.busy || state.end)) return
    const token = ++state.version
    if (reset) { state.page = 0; state.end = false; state.ids.clear(); ref.current?.setList([], false, false) }
    state.busy = true
    ref.current?.setStatus('loading')
    try {
      const result = await searchMf(pluginId(source), keyword, state.page + 1)
      if (token !== state.version) return
      const songs = result.list.filter(song => !state.ids.has(song.id))
      for (const song of songs) state.ids.add(song.id)
      state.end = result.end || !songs.length
      ref.current?.setList(songs, state.page > 0, false)
      state.page++
      ref.current?.setStatus(state.end ? 'end' : 'idle')
    } catch { if (token === state.version) ref.current?.setStatus('error') }
    finally { if (token === state.version) state.busy = false }
  }
  useEffect(() => {
    const state = loader.current
    void load(true)
    return () => { state.version++ }
  }, [keyword, source])
  return <OnlineList ref={ref} onRefresh={() => { void load(true) }} onLoadMore={() => { void load() }} />
}
