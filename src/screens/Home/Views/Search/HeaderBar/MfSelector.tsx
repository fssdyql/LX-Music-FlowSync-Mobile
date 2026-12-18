import type { SearchType } from '@/store/search/state'
import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { View } from 'react-native'
import DorpDownMenu from '@/components/common/DorpDownMenu'
import Text from '@/components/common/Text'
import { useSourceListI18n } from '@/components/SourceSelector'
import { getMfPlatforms, subscribeSessions } from '@/core/engines/runtime'
import { createStyle } from '@/utils/tools'
import type { Source } from '@/store/search/music/state'

export type MfId = `mf:${string}`
export type SearchPlatform = Source | MfId
export function isMf(id: SearchPlatform): id is MfId { return id.startsWith('mf:') }
export interface PickerHandle { setSourceList: (list: readonly Source[], active: SearchPlatform, type: SearchType) => void }
export default forwardRef<PickerHandle, { onSourceChange: (source: SearchPlatform) => void }>(({ onSourceChange }, ref) => {
  const [sources, setSources] = useState<readonly Source[]>([])
  const [current, setCurrent] = useState<SearchPlatform>('kw')
  const [type, setType] = useState<SearchType>('music')
  const [, updateSources] = useState(0)
  const extensions = getMfPlatforms(type)
  const builtIn = useSourceListI18n(sources)
  useImperativeHandle(ref, () => ({ setSourceList(list, active, nextType) {
    setSources(list); setCurrent(active); setType(nextType)
  } }), [])
  useEffect(() => subscribeSessions(() => updateSources(revision => revision + 1)), [])
  const menus: Array<{label: string, action: SearchPlatform}> = [...builtIn]
  for (const ext of extensions) menus.push({ action: ext.id as MfId, label: ext.label })
  const active = menus.find(m => m.action === current)
  useEffect(() => {
    if (isMf(current) && !active && sources.length) {
      setCurrent(sources[0]); onSourceChange(sources[0])
    }
  }, [current, active, sources, onSourceChange])
  return <DorpDownMenu menus={menus} activeId={current} center fontSize={15} onPress={({ action }) => {
    setCurrent(action); onSourceChange(action)
  }}><View style={styles.source}><Text size={15} numberOfLines={1} style={{ textAlign: 'center' }}>{active?.label || ''}</Text></View></DorpDownMenu>
})
const styles = createStyle({ source: { height: '100%', justifyContent: 'center', paddingHorizontal: 15, maxWidth: 150 } })
