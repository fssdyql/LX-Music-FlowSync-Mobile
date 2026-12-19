import { useEffect, useRef, useState } from 'react'
import { Alert, FlatList, View } from 'react-native'
import { getAutoUpdates, saveAutoUpdates, syncableLists } from '@/core/autoUpdateLists'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import Button from '@/screens/Home/Views/Setting/components/Button'
import SettingsDialogActions from './SettingsDialogActions'

export default function AutoUpdateDialog({ onClose }: { onClose: () => void }) {
  const t = useI18n()
  const theme = useTheme()
  const dialog = useRef<DialogType>(null)
  const [rows] = useState(syncableLists)
  const [selected, setSelected] = useState<Set<string>>()
  const [saving, setSaving] = useState(false)
  const close = () => dialog.current?.setVisible(false)
  useEffect(() => {
    let live = true
    dialog.current?.setVisible(true)
    void getAutoUpdates().then(ids => {
      if (live) setSelected(new Set(rows.filter(row => ids.has(row.id)).map(row => row.id)))
    }).catch(() => {
      if (live) { close(); Alert.alert(global.i18n.t('fs_failed')) }
    })
    return () => { live = false }
  }, [rows])
  const save = async() => {
    if (!selected || saving) return
    setSaving(true)
    try { await saveAutoUpdates(selected); close() } catch {
      setSaving(false)
      Alert.alert(t('fs_failed'))
    }
  }
  const disabled = saving || !selected
  return <Dialog ref={dialog} onHide={onClose} bgHide={false} keyHide={!saving} closeBtn={!saving}>
    <View style={styles.content}>
      <Text size={16} style={styles.title}>{t('fs_auto_update')}</Text>
      {rows.length ? <>
        <Text size={13} color={theme['c-font-label']}>{t('fs_auto_update_hint')}</Text>
        <View style={styles.tools}>
          <Button disabled={disabled || selected?.size === rows.length} onPress={() => setSelected(new Set(rows.map(row => row.id)))}>{t('fs_select_all')}</Button>
          <Button disabled={disabled || !selected?.size} onPress={() => setSelected(new Set())}>{t('fs_choose_none')}</Button>
          <Text size={12} color={theme['c-font-label']}>{selected?.size ?? 0}/{rows.length}</Text>
        </View>
        <FlatList style={styles.list} data={rows} extraData={selected} keyExtractor={row => row.id}
          renderItem={({ item }) => <View style={styles.item}>
            <CheckBox disabled={disabled} check={!!selected?.has(item.id)} onChange={checked => setSelected(previous => {
              const next = new Set(previous)
              if (checked) next.add(item.id)
              else next.delete(item.id)
              return next
            })}>
              <Text numberOfLines={1} size={14}>{item.name}</Text>
            </CheckBox>
          </View>} />
      </> : <Text size={14} color={theme['c-font-label']} style={styles.empty}>{t('fs_auto_update_empty')}</Text>}
    </View>
    <SettingsDialogActions cancel={{ label: t(rows.length ? 'cancel' : 'close'), onPress: close, disabled: saving }}
      confirm={rows.length ? { label: t('fs_save_button'), onPress: () => { void save() }, disabled } : undefined} />
  </Dialog>
}

const styles = createStyle({
  content: { flexShrink: 1, paddingTop: 15, paddingHorizontal: 15 },
  title: { textAlign: 'center', marginBottom: 12 },
  tools: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingVertical: 9 },
  list: { flexGrow: 0, flexShrink: 1 },
  item: { paddingVertical: 3 },
  empty: { textAlign: 'center', paddingVertical: 8 },
})
