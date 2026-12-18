import { BorderRadius } from '@/theme'
import { exitApp } from '@/core/common'
import React, { useEffect, useState, type ReactNode } from 'react'
import { Alert, Modal, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { backup, readArchive, restore } from './backup'
import { shield } from './accounts'

export const Action = ({ label, onPress, disabled = false }: { label: string, onPress: () => void, disabled?: boolean }) => {
  const theme = useTheme()
  return <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={onPress} style={{ opacity: disabled ? 0.45 : 1, paddingVertical: 11, paddingHorizontal: 10 }}>
    <Text size={14} color={theme['c-primary-font']}>{label}</Text>
  </TouchableOpacity>
}
export const Row = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>{children}</View>
export const Panel = ({ title, close, children }: { title: string, close: () => void, children: ReactNode }) => {
  const theme = useTheme()
  const t = useI18n()
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.35)' }}>
      <View style={{ width: '92%', maxWidth: 600, maxHeight: '88%', borderRadius: BorderRadius.normal, padding: 15, backgroundColor: theme['c-content-background'] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text size={18} color={theme['c-primary']}>{title}</Text><Action label={t('fs_close')} onPress={close} />
        </View>
        {children}
      </View>
    </View>
  </Modal>
}
function BackupPanel({ close }: { close: () => void }) {
  const t = useI18n()
  const theme = useTheme()
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { shield(true); return () => { shield(false) } }, [])
  const run = async (read: boolean) => {
    if (busy || pass.length < 8) return
    setBusy(true)
    try {
      if (read) {
        const data = await readArchive(pass)
        if (!data) return
        const consent = await new Promise<boolean>(resolve => Alert.alert(t('fs_restore'), t('fs_overwrite'), [{ text: t('fs_cancel'), onPress: () => resolve(false) }, { text: t('fs_confirm'), onPress: () => resolve(true) }], { cancelable: false }))
        if (!consent) return
        await restore(data)
      } else if (!(await backup(pass))) return
      if (read) {
        Alert.alert(t('fs_restore'), t('fs_restart'), [{ text: t('fs_exit_after_restore'), onPress: () => exitApp('Restore completed') }], { cancelable: false })
      } else Alert.alert(t('fs_done'))
      setPass('')
      close()
    } catch { Alert.alert(t('fs_failed')) } finally { setBusy(false) }
  }
  return <Panel title={t('fs_archive')} close={() => { if (!busy) close() }}>
    <Text size={13}>{t('fs_security')}</Text>
    <TextInput secureTextEntry autoCorrect={false} autoCapitalize="none" autoComplete="off" value={pass} editable={!busy} onChangeText={setPass} placeholder={t('fs_pass')} placeholderTextColor={theme['c-350']} style={{ color: theme['c-primary-font'], borderBottomWidth: 1, borderColor: theme['c-primary'], padding: 10 }} />
    <Row>{[false, true].map(read => <Action key={String(read)} disabled={busy || pass.length < 8} label={read ? t('fs_restore') : t('fs_backup')} onPress={() => { void run(read) }} />)}</Row>
  </Panel>
}
export function ArchiveButton() {
  const [open, setOpen] = useState(false)
  const t = useI18n()
  return <><Action label={t('fs_backup')} onPress={() => setOpen(true)} />{open && <BackupPanel close={() => setOpen(false)} />}</>
}
