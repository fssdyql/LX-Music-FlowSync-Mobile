import { BorderRadius } from '@/theme'
import { memo, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import Button from '@/screens/Home/Views/Setting/components/Button'
import { accountSupported, getAccountLists, enableAccountPlayback, getAccountStatus, login, logout, providers, shield, type AccountStatus, type Provider, type RemoteList } from './index'
import { syncPlaylist } from './sync'

export default memo(function AccountSettings() {
  const t = useI18n()
  const theme = useTheme()
  const color = theme['c-primary-font-active']
  const [open, setOpen] = useState(false)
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

  const back = () => {
    generation.current++
    locked.current = false
    setBusy(false)
    setError('')
    setProgress('')
    draft.current = ''
    if (editing || syncing) {
      setEditing(undefined)
      setSyncing(undefined)
      setLists([])
      setDone([])
    } else {
      setOpen(false)
      shield(false)
    }
  }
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
    setOpen(true)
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
  const active = editing ?? syncing
  return <View style={styles.entry}>
    <Button onPress={show}>{t('fs_account')}</Button>
    <Modal transparent animationType="fade" visible={open} onRequestClose={back}>
      <KeyboardAvoidingView behavior="height" style={styles.overlay}>
        <View style={[styles.panel, { backgroundColor: theme['c-content-background'] }]}>
          <View style={styles.row}>
            <Text size={17} color={color} style={styles.grow}>{active ? t(`fs_source_${active}`) : t('fs_account')}</Text>
            <Button onPress={back}>{t(active ? 'back' : 'close')}</Button>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {!accountSupported ? <Text>{t('fs_cookie_unsupported')}</Text>
              : editing ? <>
                <Text size={13}>{t('fs_cookie_help')}</Text>
                <TextInput key={editing} style={[styles.input, { color: theme['c-font'], borderColor: color }]} secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="noExcludeDescendants" maxLength={16384} placeholder="Cookie" placeholderTextColor={theme['c-font']} editable={!busy} onChangeText={text => { draft.current = text }} onSubmitEditing={save} />
                <View style={styles.row}><Button disabled={busy} onPress={save}>{t('confirm')}</Button></View>
              </> : syncing ? <>
                <Text size={13}>{t('fs_sync_tip')}</Text>
                {lists.length ? <View style={styles.row}><Button disabled={busy} onPress={() => { sync(lists) }}>{t('fs_sync_all')}</Button></View> : !busy && !error ? <Text>{t('fs_empty')}</Text> : null}
                {lists.map(item => <TouchableOpacity key={item.id} disabled={busy} onPress={() => { sync([item]) }} style={styles.row}>
                  <Text style={styles.grow} numberOfLines={2}>{item.name}</Text>
                  <Text color={color}>{done.includes(item.id) ? t('fs_sync_success') : item.count || ''}</Text>
                </TouchableOpacity>)}
              </> : <>
                <View style={styles.row}>
                  <Text style={styles.grow}>{t('fs_cookie_usage')}</Text>
                  <Switch disabled={busy || !status} value={!!status?.enabled} onValueChange={value => { void perform(async() => enableAccountPlayback(value)) }} />
                </View>
                {providers.map(key => <View key={key} style={styles.group}>
                  <Text color={color}>{t(`fs_source_${key}`)}{status?.[key] ? ' · ' + t('fs_cookie_saved') : ''}</Text>
                  <View style={styles.row}>
                    {status?.[key] ? <>
                      <Button disabled={busy} onPress={() => { showLists(key) }}>{t('fs_cookie_sync')}</Button>
                      <Button disabled={busy} onPress={() => { clear(key) }}>{t('fs_cookie_clear')}</Button>
                    </> : <Button disabled={busy} onPress={() => { setError(''); setEditing(key) }}>{t('fs_cookie_set')}</Button>}
                  </View>
                </View>)}
              </>}
          </ScrollView>
          {busy ? <View style={styles.row}><ActivityIndicator color={color} /><Text style={styles.grow} numberOfLines={1}>{progress || t('loading')}</Text></View> : null}
          {error ? <Text color={color}>{error}</Text> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </View>
})

const styles = StyleSheet.create({
  entry: { paddingLeft: 25, paddingVertical: 8, alignItems: 'flex-start' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0006' },
  panel: { width: '90%', maxWidth: 520, maxHeight: '86%', borderRadius: BorderRadius.normal, paddingHorizontal: 18, paddingVertical: 12 },
  grow: { flex: 1, marginHorizontal: 4 },
  group: { paddingTop: 10 },
  content: { paddingVertical: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: 44, paddingVertical: 5 },
  input: { marginVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 44 },
})
