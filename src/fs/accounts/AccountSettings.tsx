import Dialog, { type DialogType } from '@/components/common/Dialog'
import CheckBox from '@/components/common/CheckBox'
import SettingsDialogActions from '../SettingsDialogActions'
import { scaleSizeW } from '@/utils/pixelRatio'
import { memo, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import Button from '@/screens/Home/Views/Setting/components/Button'
import { accountSupported, getAccountLists, enableAccountPlayback, getAccountStatus, login, logout, providers, shield, type AccountStatus, type Provider, type RemoteList } from './index'
import { syncPlaylist } from './sync'

export default memo(function AccountSettings() {
  const t = useI18n()
  const theme = useTheme()
  const color = theme['c-primary-font']
  const dialog = useRef<DialogType>(null)
  const detail = useRef<DialogType>(null)
  const [status, setStatus] = useState<AccountStatus>()
  const [editing, setEditing] = useState<Provider>()
  const [syncing, setSyncing] = useState<Provider>()
  const [lists, setLists] = useState<RemoteList[]>([])
  const [done, setDone] = useState<string[]>([])
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const draft = useRef('')
  const generation = useRef(0)
  const locked = useRef(false)
  useEffect(() => () => {
    generation.current++
    draft.current = ''
    shield(false)
  }, [])

  const reset = () => {
    generation.current++
    locked.current = false
    draft.current = ''
    setEditing(undefined)
    setSyncing(undefined)
    setBusy(false)
    setError('')
    setProgress('')
    setLists([])
    setDone([])
  }
  const dismiss = () => {
    reset()
    shield(false)
  }
  const close = () => dialog.current?.setVisible(false)
  const back = () => detail.current?.setVisible(false)
  const active = editing ?? syncing
  useEffect(() => { if (active) detail.current?.setVisible(true) }, [active])
  const perform = async(task: () => Promise<void>, sync = false) => {
    if (locked.current) return
    locked.current = true
    const token = generation.current
    setBusy(true)
    setError('')
    try {
      await task()
      const info = await getAccountStatus()
      if (generation.current === token) setStatus(info)
    } catch {
      if (generation.current === token) setError(t(sync ? 'fs_sync_error' : 'fs_cookie_bad'))
    } finally {
      if (generation.current === token) {
        locked.current = false
        setBusy(false)
        setProgress('')
      }
    }
  }
  const show = () => {
    shield(true)
    setStatus(undefined)
    dialog.current?.setVisible(true)
    void perform(async() => {})
  }
  const save = () => {
    if (!editing) return
    const token = generation.current
    void perform(async() => {
      await login(editing, draft.current)
      if (token !== generation.current) return
      draft.current = ''
      setEditing(undefined)
    })
  }
  const showLists = (key: Provider) => {
    const token = generation.current
    setSyncing(key)
    setLists([])
    setDone([])
    void perform(async() => {
      const items = await getAccountLists(key)
      if (token === generation.current) setLists(items)
    }, true)
  }
  const sync = (items: RemoteList[]) => {
    if (!syncing) return
    const token = generation.current
    void perform(async() => {
      let failures = 0
      for (const [idx, item] of items.entries()) {
        if (token !== generation.current) return
        setProgress((idx + 1) + '/' + items.length + '  ' + item.name)
        try {
          await syncPlaylist(syncing, item)
          if (token === generation.current) setDone(keys => [...keys, item.id])
        } catch { failures++ }
      }
      if (failures) throw new Error('Sync failed')
    }, true)
  }
  const clear = (key: Provider) => Alert.alert(t('fs_cookie_clear'), t('fs_cookie_clear_tip'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('confirm'), style: 'destructive', onPress: () => { void perform(async() => logout(key)) } },
  ])
  const feedback = <>
    {busy && <View style={styles.row}>
      <ActivityIndicator color={color} size="small" />
      <Text style={styles.progress} size={13} numberOfLines={1}>{progress || t('loading')}</Text>
    </View>}
    {!!error && <Text size={13} color={color} style={styles.message}>{error}</Text>}
  </>
  return <View style={styles.entry}>
    <Button onPress={show}>{t('fs_account')}</Button>
    <Dialog ref={dialog} onHide={dismiss} bgHide={false} keyHide={!busy} closeBtn={!busy}>
      <View style={styles.content}>
        <Text style={styles.title} size={16}>{t('fs_account')}</Text>
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          {!accountSupported ? <Text size={14}>{t('fs_cookie_unsupported')}</Text> : <>
            <View style={styles.option}>
              <CheckBox disabled={busy || !status} check={!!status?.enabled} label={t('fs_cookie_usage')}
                onChange={value => { void perform(async() => enableAccountPlayback(value)) }} />
            </View>
            {providers.map(key => <View key={key} style={styles.provider}>
              <View style={styles.providerName}>
                <Text size={14} numberOfLines={1}>{t(`fs_source_${key}`)}</Text>
                {!!status?.[key] && <Text size={12} color={color}>{t('fs_cookie_saved')}</Text>}
              </View>
              <View style={styles.actions}>
                {status?.[key] ? <>
                  <Button disabled={busy} onPress={() => showLists(key)}>{t('fs_cookie_sync')}</Button>
                  <Button disabled={busy} onPress={() => clear(key)}>{t('fs_cookie_clear')}</Button>
                </> : <Button disabled={busy} onPress={() => { setError(''); setEditing(key) }}>{t('fs_cookie_set')}</Button>}
              </View>
            </View>)}
          </>}
        </ScrollView>
        {!active && feedback}
      </View>
      <SettingsDialogActions cancel={{ label: t('close'), onPress: close, disabled: busy }} />
    </Dialog>
    {active && <Dialog ref={detail} onHide={reset} bgHide={false} keyHide={!editing || !busy} closeBtn={!editing || !busy}>
      <View style={styles.content}>
        <Text size={16} style={styles.title}>{t(`fs_source_${active}`)}</Text>
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          {editing ? <>
            <Text size={13} color={theme['c-font-label']}>{t('fs_cookie_help')}</Text>
            <TextInput key={editing} secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false} autoComplete="off"
              importantForAutofill="noExcludeDescendants" maxLength={16384} placeholder="Cookie" placeholderTextColor={theme['c-350']}
              style={[styles.input, { color: theme['c-font'], backgroundColor: theme['c-primary-input-background'] }]}
              editable={!busy} onChangeText={value => { draft.current = value }} onSubmitEditing={save} />
          </> : <>
            <Text size={13} color={theme['c-font-label']}>{t('fs_sync_tip')}</Text>
            {!busy && !error && !lists.length && <Text size={14} style={styles.message}>{t('fs_empty')}</Text>}
            {lists.map(item => <TouchableOpacity key={item.id} disabled={busy} onPress={() => sync([item])} style={styles.row}>
              <Text style={styles.playlist} size={14} numberOfLines={2}>{item.name}</Text>
              <Text size={12} color={color}>{done.includes(item.id) ? t('fs_sync_success') : item.count || ''}</Text>
            </TouchableOpacity>)}
          </>}
        </ScrollView>
        {feedback}
      </View>
      <SettingsDialogActions cancel={{ label: t('back'), onPress: back, disabled: !!editing && busy }}
        confirm={editing ? { label: t('fs_save_button'), onPress: save, disabled: busy }
          : lists.length ? { label: t('fs_sync_all'), onPress: () => sync(lists), disabled: busy } : undefined} />
    </Dialog>}
  </View>
})

const styles = StyleSheet.create({
  entry: { paddingLeft: scaleSizeW(25), marginBottom: 12, alignItems: 'flex-start' },
  content: { flexShrink: 1, paddingTop: 15, paddingHorizontal: 15 },
  title: { textAlign: 'center', marginBottom: 12 },
  scroll: { flexShrink: 1, flexGrow: 0 },
  option: { marginBottom: 5 },
  provider: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', paddingVertical: 5 },
  providerName: { paddingRight: 10, paddingVertical: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 4, marginRight: -10 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingVertical: 5 },
  playlist: { flex: 1, paddingRight: 10 },
  progress: { flexShrink: 1, marginLeft: 8 },
  message: { marginTop: 10 },
  input: { marginTop: 12, borderRadius: 4, paddingHorizontal: 10, paddingVertical: 8 },
})
