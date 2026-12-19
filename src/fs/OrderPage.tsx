import { useEffect, useRef, useState } from 'react'
import { Alert, FlatList, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { styles as listStyles } from '@/components/MusicAddModal/ListItem'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { updateUserListPosition } from '@/core/list'
import listState from '@/store/list/state'

export default function ListPositionDialog({ selected, onClose }: { selected: string, onClose: () => void }) {
  const ref = useRef<DialogType>(null)
  const [rows] = useState(() => listState.userList.slice())
  const [saving, setSaving] = useState(false)
  const theme = useTheme()
  const t = useI18n()
  useEffect(() => { ref.current?.setVisible(true) }, [])
  const close = () => ref.current?.setVisible(false)
  const move = async(index: number) => {
    if (saving || rows[index]?.id === selected) return
    const live = listState.userList
    if (!rows.some(row => row.id === selected) || rows.length !== live.length || rows.some((item, i) => live[i]?.id !== item.id)) {
      close()
      Alert.alert(t('fs_move_changed'))
      return
    }
    setSaving(true)
    try { await updateUserListPosition(index, [selected]); close() } catch {
      setSaving(false)
      Alert.alert(t('fs_failed'))
    }
  }
  return <Dialog ref={ref} onHide={onClose} bgHide={!saving} closeBtn={!saving} keyHide={!saving}>
    <View style={{ flexShrink: 1, paddingHorizontal: 15, paddingTop: 12, paddingBottom: 5 }}>
      <Text size={16} style={{ textAlign: 'center', marginBottom: 12 }}>{t('fs_choose_position')}</Text>
      <FlatList style={{ flexGrow: 0, flexShrink: 1 }} data={rows} keyExtractor={row => row.id}
        renderItem={({ item, index }) => {
          const current = item.id === selected
          return <Button disabled={current || saving} onPress={() => { void move(index) }}
            style={{ ...listStyles.button, marginRight: 0, backgroundColor: theme['c-button-background'], borderColor: current ? theme['c-primary'] : theme['c-primary-light-400-alpha-300'] }}>
            <Text numberOfLines={1} size={14} color={theme[current ? 'c-primary-font' : 'c-button-font']}>{index + 1}. {item.name}</Text>
          </Button>
        }} />
    </View>
  </Dialog>
}
