import { useEffect, useRef, useState } from 'react'
import { Alert, ScrollView, TextInput, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Button from '@/components/common/Button'
import SettingButton from '@/screens/Home/Views/Setting/components/Button'
import { useFilePicker, type FileTarget } from './useFilePicker'
import { exitApp } from '@/core/common'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { backup, readArchive, restore } from './backup'
import { shield } from './accounts'

export function BackupPanel({ close, restoreOnly = false }: { close: (restored: boolean) => void, restoreOnly?: boolean }) {
  const t = useI18n()
  const theme = useTheme()
  const dialog = useRef<DialogType>(null)
  const restored = useRef(false)
  const { choose, picker } = useFilePicker()
  useEffect(() => { dialog.current?.setVisible(true) }, [])
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { shield(true); return () => { shield(false) } }, [])
  const run = async(read: boolean, { oem, localPath }: FileTarget) => {
    if (busy || pass.length < 8) return
    setBusy(true)
    try {
      if (read) {
        const data = await readArchive(pass, oem, localPath)
        if (!data) return
        const consent = await new Promise<boolean>(resolve => Alert.alert(t('fs_restore'), t('fs_overwrite'), [{ text: t('fs_cancel'), onPress: () => resolve(false) }, { text: t('fs_confirm'), onPress: () => resolve(true) }], { cancelable: false }))
        if (!consent) return
        await restore(data)
        restored.current = true
      } else if (!(await backup(pass, oem, localPath))) return
      if (read) {
        Alert.alert(t('fs_restore'), t('fs_restart'), [{ text: t('fs_exit_after_restore'), onPress: () => exitApp('Restore completed') }], { cancelable: false })
      } else Alert.alert(t('fs_done'))
      setPass('')
      dialog.current?.setVisible(false)
    } catch { Alert.alert(t('fs_failed')) } finally { setBusy(false) }
  }
  const pick = (read: boolean) => {
    choose({ title: t(read ? 'fs_restore' : 'fs_backup'), dirOnly: !read, filter: read ? ['fsmb'] : undefined }, target => { void run(read, target) })
  }
  return <Dialog ref={dialog} bgHide={false} keyHide={!busy} closeBtn={!busy} onHide={() => close(restored.current)}>
    <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ padding: 15 }}>
      <Text size={16} style={{ textAlign: 'center', marginBottom: 15 }}>{t(restoreOnly ? 'fs_restore' : 'fs_archive')}</Text>
      <Text size={13} color={theme['c-font-label']}>{t('fs_security')}</Text>
      <TextInput secureTextEntry autoCorrect={false} autoCapitalize="none" autoComplete="off" value={pass} editable={!busy}
        onChangeText={setPass} placeholder={t('fs_pass')} placeholderTextColor={theme['c-350']}
        style={{ marginTop: 12, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 4, color: theme['c-font'], backgroundColor: theme['c-primary-input-background'] }} />
    </ScrollView>
    <View style={{ flexDirection: 'row', paddingLeft: 15, paddingBottom: 15 }}>
      {(['close', 'fs_backup', 'fs_restore'] as const).filter(label => !restoreOnly || label !== 'fs_backup').map(label => {
        const disabled = busy || (label !== 'close' && pass.length < 8)
        return <Button key={label} disabled={disabled} onPress={() => { if (label === 'close') dialog.current?.setVisible(false); else pick(label === 'fs_restore') }}
          style={{ flex: 1, marginRight: 15, paddingVertical: 10, alignItems: 'center', borderRadius: 4, opacity: disabled ? 0.5 : 1, backgroundColor: theme['c-button-background'] }}>
          <Text size={14} color={theme['c-button-font']}>{t(label)}</Text>
        </Button>
      })}
    </View>
    {picker}
  </Dialog>
}

export function ArchiveButton() {
  const [open, setOpen] = useState(false)
  const t = useI18n()
  return <><SettingButton onPress={() => setOpen(true)}>{t('fs_backup')}</SettingButton>{open && <BackupPanel close={() => setOpen(false)} />}</>
}
