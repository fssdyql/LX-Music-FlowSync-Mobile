import { useRef, useState } from 'react'
import { Alert, FlatList, TouchableOpacity, View } from 'react-native'
import { updateUserListPosition } from '@/core/list'
import listState from '@/store/list/state'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { pop } from '@/navigation/utils'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { PageFrame, Tool, GlyphButton } from './Elements'

export default function OrderPage({ componentId, selected }: { componentId: string, selected: string }) {
  const t = useI18n()
  const c = useTheme()
  const [initial] = useState(() => listState.userList.slice())
  const [rows, setRows] = useState(initial)
  const [saving, setSaving] = useState(false)
  const ref = useRef<FlatList<(typeof rows)[number]>>(null)
  const position = rows.findIndex(item => item.id === selected)
  const move = (target: number) => {
    if (saving || target === position || position < 0) return
    const next = [...rows]
    const [item] = next.splice(position, 1)
    next.splice(target, 0, item)
    setRows(next)
    requestAnimationFrame(() => ref.current?.scrollToIndex({ index: target, viewPosition: 0.5 }))
  }
  const save = async() => {
    if (saving || position < 0) return
    if (initial.length !== listState.userList.length || initial.some((item, i) => listState.userList[i]?.id !== item.id)) {
      Alert.alert(t('fs_move_changed'))
      return
    }
    setSaving(true)
    try { await updateUserListPosition(position, [selected]); await pop(componentId) }
    catch { setSaving(false); Alert.alert(t('fs_failed')) }
  }
  return <PageFrame title={t('fs_move_title')} componentId={componentId} tools={<GlyphButton name="back-2" label={t('fs_undo')} onPress={() => move(initial.findIndex(row => row.id === selected))} disabled={saving || rows === initial} />}>
    <View style={{ marginHorizontal: 16, marginVertical: 10 }}>
      <Text numberOfLines={1} size={16} color={c['c-primary-font']}>{rows[position]?.name} · {position + 1}/{rows.length}</Text>
      <Text size={12} color={c['c-350']} style={{ marginTop: 5 }}>{t('fs_order_hint')}</Text>
    </View>
    <FlatList ref={ref} data={rows} initialScrollIndex={Math.max(0, position - 3)} getItemLayout={(_, i) => ({ index: i, length: 58, offset: 58 * i })} keyExtractor={item => item.id} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 16 }} renderItem={({ item, index }) => {
      const current = item.id === selected
      return <TouchableOpacity accessibilityState={{ selected: current }} onPress={() => move(index)} style={{ height: 58, flexDirection: 'row', paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', backgroundColor: current ? c['c-primary-light-700-alpha-500'] : 'transparent' }}>
        <Text size={13} color={current ? c['c-primary-font'] : c['c-350']} style={{ width: 34 }}>{String(index + 1).padStart(2, '0')}</Text>
        <Icon name="list-order" size={18} color={current ? c['c-primary'] : c['c-350']} />
        <Text size={15} numberOfLines={1} color={current ? c['c-primary-font'] : c['c-font']} style={{ flex: 1, marginHorizontal: 12 }}>{item.name}</Text>
        {current && <Icon name="checkbox-marked" color={c['c-primary']} size={19} />}
      </TouchableOpacity>
    }} />
    <View style={{ borderTopColor: c['c-border-background'], borderTopWidth: 0.5, flexDirection: 'row', padding: 14 }}>
      <Tool title={t('fs_first')} onPress={() => move(0)} disabled={position <= 0} />
      <View style={{ marginHorizontal: 8 }}><Tool title={t('fs_last')} onPress={() => move(rows.length - 1)} disabled={position === rows.length - 1} /></View>
      <View style={{ flex: 1 }}><Tool primary title={t('fs_confirm')} disabled={saving || position < 0 || initial[position]?.id === selected} onPress={() => { void save() }} /></View>
    </View>
  </PageFrame>
}
