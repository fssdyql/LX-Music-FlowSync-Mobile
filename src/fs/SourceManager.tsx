import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import { importSourceFiles } from './importSources'
import Feather from 'react-native-vector-icons/Feather'
import { updateSetting } from '@/core/common'
import { useFilePicker, type FileTarget } from './useFilePicker'
import DorpDownMenu from '@/components/common/DorpDownMenu'
import DialogButton from '@/components/common/Button'
import { getUserApiScript } from '@/utils/data'
import { readMFManifest, formatPluginVersion } from '@/core/engines/mfManifest'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, FlatList, ScrollView, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useUserApiList } from '@/store/userApi'
import { useSettingValue } from '@/store/setting/hook'
import { getSelectedSources } from '@/core/apiSource'
import { readPluginOptions, savePluginOptions } from '@/utils/nativeModules/userApi'
import { isNewerMF } from '@/core/engines/pluginFile'
import { removeUserApi, setUserApiAllowShowUpdateAlert } from '@/core/userApi'
import { sourceDescription, startSources, subscribeSessions } from '@/core/engines/runtime'
import { parseFeed, parsePlugin, resolvePluginUrl, type FeedItem, type Engine } from '@/core/engines/pluginFile'
import { toast } from '@/utils/tools'
import { GlyphButton } from './Elements'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Button from '@/screens/Home/Views/Setting/components/Button'
import CheckBox from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'
import { readSourceFile, getSourceText, readFeeds, saveFeeds, installPackages, installItems, type Feed } from './sourceStore'

interface Preview { feed: Feed, items: FeedItem[], rejected: number }
export default function SourceManager({ dismiss }: { dismiss: () => void }) {
  const dialog = useRef<DialogType>(null)
  const t = useI18n()
  useEffect(() => { dialog.current?.setVisible(true) }, [])
  return <Dialog ref={dialog} title={t('fs_mf_plugins')} bgHide={false} onHide={dismiss}>
    <PluginList close={() => dialog.current?.setVisible(false)} />
  </Dialog>
}

function PluginList({ close }: { close: () => void }) {
  const engine: Engine = 'mf'
  const t = useI18n()
  const c = useTheme()
  const { choose, picker } = useFilePicker()
  const scripts = useRef<FileSelectType>(null)
  const installed = useUserApiList()
  const plugins = useMemo(() => installed.filter(item => item.engine === 'mf'), [installed])
  const [legacy, setLegacy] = useState(new Map<LX.UserApi.UserApiInfo, ReturnType<typeof readMFManifest>>())
  useEffect(() => {
    let live = true
    // Read older records without executing disabled plugins. Runtime metadata takes precedence.
    const readMissing = async() => {
      const manifests = new Map<LX.UserApi.UserApiInfo, ReturnType<typeof readMFManifest>>()
      for (const item of plugins) {
        if (!live) return
        if (item.mfFields != null && item.version) continue
        try {
          const script = await getUserApiScript(item.id)
          if (!live) return
          manifests.set(item, readMFManifest(script))
        } catch { /* Metadata is optional for an unavailable script. */ }
      }
      if (live) setLegacy(manifests)
    }
    void readMissing()
    return () => { live = false }
  }, [plugins])
  const list = useMemo(() => plugins.map(item => {
    const extra = legacy.get(item)
    return extra ? { ...item, mfFields: item.mfFields ?? extra.mfFields, version: item.version || extra.version || '' } : item
  }), [plugins, legacy])
  const activeEngine = useSettingValue('player.engineMode')
  useSettingValue('common.apiSources')
  const active = getSelectedSources()
  const inactive = activeEngine === 'lx'
  const [config, setConfig] = useState<LX.UserApi.UserApiInfo>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [versions, setVersions] = useState<Record<string, string>>({})
  const checkedUpdates = useRef(new Set<string>())
  const [tab, setTab] = useState(0)
  const [url, setUrl] = useState('')
  const [input, showInput] = useState(false)
  const [feeds, setFeeds] = useState<Feed[]>([])
  const [preview, setPreview] = useState<Preview>()
  const [picked, select] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [, update] = useState(0)
  useEffect(() => {
    void readFeeds().then(setFeeds).catch(() => {})
    return subscribeSessions(() => update(n => n + 1))
  }, [])
  const optionsDialog = useRef<DialogType>(null)
  const hideConfig = () => optionsDialog.current?.setVisible(false)
  useEffect(() => { if (config) optionsDialog.current?.setVisible(true) }, [config])
  const closeConfig = () => { setConfig(undefined); setValues({}) }
  const openConfig = async(item: LX.UserApi.UserApiInfo) => {
    if (busy) return
    try {
      const fields = item.mfFields
      if (!fields?.length) return
      const stored = await readPluginOptions(item.id)
      const selected: Record<string, string> = {}
      for (const field of fields) selected[field.key] = stored[field.key] ?? ''
      setValues(selected)
      setConfig({ ...item, mfFields: fields })
    } catch { Alert.alert(t('fs_mf_options_error')) }
  }
  const saveConfig = async() => {
    if (!config || busy) return
    setBusy(true)
    try {
      await savePluginOptions(config.id, Object.values(values).some(Boolean) ? values : {})
      if (getSelectedSources().includes(config.id)) startSources([config.id])
      hideConfig()
    } catch { Alert.alert(t('fs_mf_options_error')) } finally { setBusy(false) }
  }
  useEffect(() => {
    for (const item of list) {
      const address = item.origin || item.mfUrl
      if (!address || !item.version || !item.allowShowUpdateAlert) continue
      const key = JSON.stringify([item.id, item.version, address])
      if (checkedUpdates.current.has(key)) continue
      checkedUpdates.current.add(key)
      void getSourceText(address).then(raw => {
        const pkg = parsePlugin(raw, 'mf', address)
        if (isNewerMF(item.version, pkg.version)) setVersions(prev => ({ ...prev, [item.id]: pkg.version }))
      }).catch(() => {})
    }
  }, [list])
  const reviewUpdate = async(item: LX.UserApi.UserApiInfo) => {
    const address = item.origin || item.mfUrl
    if (!address || busy) return
    setBusy(true)
    try {
      const pkg = parsePlugin(await getSourceText(address), 'mf', address)
      if (!isNewerMF(item.version, pkg.version)) { toast(t('fs_mf_latest')); return }
      const accepted = await new Promise<boolean>(resolve => Alert.alert(item.name, item.version + ' → ' + pkg.version + '\n' + t('fs_import_review_hint'), [
        { text: t('fs_cancel'), onPress: () => resolve(false) }, { text: t('fs_mf_upgrade'), onPress: () => resolve(true) },
      ], { cancelable: false }))
      if (!accepted) return
      await installPackages([{ ...pkg, replaceId: item.id }])
      setVersions(prev => ({ ...prev, [item.id]: '' }))
      toast(t('fs_import_success'))
    } catch { Alert.alert(t('fs_error_network')) } finally { setBusy(false) }
  }
  const error = (e: unknown) => {
    const key = (e as Error)?.message
    switch (key) {
      case 'fs_bad_lx': case 'fs_bad_plugin': case 'fs_invalid_url': case 'fs_feed_empty': case 'fs_too_large': return t(key)
      default: return t('fs_error_network')
    }
  }
  const read = async(address?: string, target?: FileTarget) => {
    if (busy) return
    setBusy(true)
    try {
      const link = address ? resolvePluginUrl(address) : undefined
      const value = link ? await getSourceText(link) : await readSourceFile(!!target?.oem, target?.localPath)
      if (typeof value !== 'string') return
      let feed = tab === 1
      if (!feed && /^\s*[\[{]/.test(value)) {
        try { const data = JSON.parse(value.trim()); feed = !data?.script && !!data } catch {}
      }
      if (feed) {
        const parsed = parseFeed(value, link)
        setTab(1)
        const entry = { url: link || '', title: parsed.title || link?.split('/')[2] || t('fs_source_file'), checked: Date.now(), count: parsed.items.length }
        setPreview({ feed: entry, items: parsed.items, rejected: parsed.rejected })
        select(new Set(parsed.items.map(x => x.url)))
      } else {
        const item = parsePlugin(value, engine, link)
        const accepted = await new Promise<boolean>(resolve => Alert.alert(item.name + (item.version ? ' · ' + item.version : ''), t('fs_import_review_hint'), [{ text: t('fs_cancel'), onPress: () => resolve(false) }, { text: t('fs_import'), onPress: () => resolve(true) }], { cancelable: false }))
        if (!accepted) return
        await installPackages([item])
        toast(t('fs_import_success'))
      }
      showInput(false); setUrl('')
    } catch (e) { Alert.alert(error(e)) } finally { setBusy(false) }
  }
  const replaceFeeds = async(next: Feed[]) => { await saveFeeds(next); setFeeds(next) }
  const install = async() => {
    if (!preview || !picked.size || busy) return
    setBusy(true)
    const items = preview.items.filter(x => picked.has(x.url))
    try {
      const result = await installItems(items, n => setProgress(String(n) + '/' + items.length))
      if (preview.feed.url) await replaceFeeds([preview.feed, ...feeds.filter(x => x.url !== preview.feed.url)])
      if (result.failed.length) {
        setPreview({ ...preview, items: result.failed, rejected: 0 })
        select(new Set(result.failed.map(x => x.url)))
        Alert.alert(t('fs_import_error'), t('fs_installed') + ' ' + result.success + '/' + items.length + '\n' + result.failed.map(x => x.name).join('、'))
      } else {
        setPreview(undefined); setTab(0)
        toast(t('fs_import_success'))
      }
    } catch { Alert.alert(t('fs_failed')) } finally { setBusy(false); setProgress('') }
  }
  const remove = (item: LX.UserApi.UserApiInfo) => Alert.alert(t('fs_remove_source'), item.name, [{ text: t('fs_cancel') }, { text: t('fs_mgr_remove'), onPress: () => { void removeUserApi([item.id]).catch(() => Alert.alert(t('fs_failed'))) } }])
  const status = (id: string) => {
    if (!active.includes(id)) return t('fs_item_off')
    if (inactive) return t('fs_inactive_engine')
    const info = sourceDescription(id)
    if (info.status === 'ready') return ''
    if (info.status === 'loading') return t('fs_item_pending')
    const missing = info.failure?.match(/Unsupported MusicFree dependency: ([\w@./-]+)/)
    if (missing) return t('fs_missing_dep') + ': ' + missing[1]
    return t(info.failure === 'fs_timeout' ? 'fs_timeout' : info.failure === 'fs_no_playable' ? 'fs_no_playable' : 'fs_load_error')
  }
  const togglePick = (key: string) => {
    if (busy) return
    const next = new Set(picked)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    select(next)
  }
  const buttonRow = (title: string, action: () => void) => <View style={styles.btn}><Button onPress={action} disabled={busy}>{title}</Button></View>
  const toolbar = <View style={styles.toolbar}>
    <View style={styles.tabRow}>
      {[t('fs_mf_tab'), t('fs_sub')].map((label, i) => <TouchableOpacity key={label} accessibilityRole="tab" accessibilityState={{ selected: tab === i }} disabled={busy}
        onPress={() => { setTab(i); showInput(false); setUrl('') }} style={[styles.tab, { borderBottomColor: tab === i ? c['c-primary'] : 'transparent' }]}>
        <Text size={15} color={tab === i ? c['c-primary-font'] : c['c-font']}>{label}</Text>
      </TouchableOpacity>)}
      <View style={{ flex: 1 }} />
      {!tab && <Text size={12} color={c['c-500']}>{list.filter(x => active.includes(x.id)).length}/{list.length}</Text>}
      {!tab && !inactive && <GlyphButton name="available_updates" label={t('fs_retry_init')} disabled={busy} onPress={() => startSources(list.filter(item => active.includes(item.id)).map(item => item.id))} />}
    </View>
    {busy ? <Text size={12} color={c['c-500']}>{t('fs_import_wait')}</Text> : tab ? <Text size={12} color={c['c-500']}>{t('fs_sub_desc')}</Text> : inactive && <TouchableOpacity accessibilityRole="button" style={styles.enable} onPress={() => {
      updateSetting({ 'player.engineMode': 'both' })
      startSources()
    }}>
      <Text size={12} color={c['c-font-label']} style={{ flexShrink: 1 }}>{t('fs_inactive_engine')}</Text>
      <Text size={13} color={c['c-primary-font']}>{t('fs_enable_mf')}</Text>
    </TouchableOpacity>}
  </View>
  const btnStyle = { ...styles.dialogBtn, backgroundColor: c['c-button-background'] }
  const action = (title: string, onPress: () => void, disabled = busy) => <DialogButton style={btnStyle} disabled={disabled} onPress={onPress}>
    <Text size={14} color={c['c-button-font']}>{title}</Text>
  </DialogButton>
  const importTypes = [{ action: 'local', label: t('user_api_btn_import_local') }, { action: 'online', label: t('user_api_btn_import_online') }] as const
  const footer = <>
    {input && <View style={styles.urlRow}>
      <TextInput value={url} editable={!busy} placeholder={t('fs_import_url_hint')} placeholderTextColor={c['c-350']} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} autoFocus keyboardType="url" style={[styles.field, { flex: 1, color: c['c-font'], borderColor: c['c-border-background'] }]} />
    </View>}
    <View style={styles.btns}>
      {input ? <>{action(t('fs_cancel'), () => showInput(false))}{action(t('fs_import'), () => { void read(url.trim()) }, busy || !url.trim())}</> : <>
        {action(t('close'), close)}
        <DorpDownMenu btnStyle={btnStyle} menus={importTypes} center onPress={({ action }) => {
          if (busy) return
          if (action === 'online') showInput(true)
          else if (tab) choose({ title: t('fs_from_file'), filter: ['json'] }, target => { void read(undefined, target) })
          else scripts.current?.show({
            title: t('fs_from_file'), filter: ['js', 'json', 'mjs', 'cjs'],
            onFiles(files) {
              if (files.length === 1 && /[.]json$/i.test(files[0].name)) {
                void read(undefined, { oem: false, localPath: files[0].path })
                return
              }
              setBusy(true)
              void importSourceFiles(files, 'mf').catch(() => Alert.alert(t('fs_import_error'))).finally(() => setBusy(false))
            },
          }, localPath => { void read(undefined, { oem: false, localPath }) })
        }}>
          <Text size={14} color={c['c-button-font']}>{t('user_api_btn_import')}</Text>
        </DorpDownMenu>
      </>}
    </View>
    {picker}
    <FileSelect ref={scripts} />
  </>
  return <View style={styles.content}>
    {!preview && toolbar}
    {preview ? <>
      <View style={styles.toolbar}>
        <Text style={styles.hint}>{preview.feed.title} · {picked.size}/{preview.items.length}</Text>
        <Text size={12} color={c['c-500']}>{t('fs_import_review_hint')}</Text>
        {preview.rejected > 0 && <Text size={12}>{t('fs_url_denied')} · {preview.rejected}</Text>}
        <View style={styles.actions}>
          {buttonRow(t(picked.size === preview.items.length ? 'fs_select_none' : 'fs_select_all'), () => select(new Set(picked.size === preview.items.length ? [] : preview.items.map(x => x.url))))}
          {buttonRow(t('fs_cancel'), () => setPreview(undefined))}
          <View style={styles.btn}><Button disabled={busy || !picked.size} onPress={() => { void install() }}>{busy ? progress : t('fs_import') + ' (' + picked.size + ')'}</Button></View>
        </View>
      </View>
      <FlatList style={styles.scroll} data={preview.items} extraData={picked} keyExtractor={item => item.url} renderItem={({ item }) => <View style={styles.item}>
        <CheckBox check={picked.has(item.url)} disabled={busy} onChange={() => togglePick(item.url)}>
          <Text numberOfLines={1}>{item.name}</Text>
        </CheckBox>
        <Text numberOfLines={2} size={12} color={c['c-500']} style={styles.sub}>{[item.version, item.url.split(/[?#]/)[0]].filter(Boolean).join(' · ')}</Text>
      </View>} />
    </> : tab ? <FlatList style={styles.scroll} keyboardShouldPersistTaps="handled" data={feeds} keyExtractor={item => item.url}
      ListEmptyComponent={<Text size={14} color={c['c-350']} style={styles.empty}>{t('fs_none')}</Text>}
      renderItem={({ item }) => <View style={styles.item}>
        <Text numberOfLines={1}>{item.title}</Text>
        <Text size={12} color={c['c-500']} style={styles.hint}>{item.url.split('/')[2]} · {item.count} {t('fs_feed_count')} · {new Date(item.checked).toLocaleDateString()}</Text>
        <View style={styles.actions}>
          <GlyphButton name="available_updates" disabled={busy} label={t('fs_feed_refresh')} onPress={() => { void read(item.url) }} />
          <GlyphButton name="remove" disabled={busy} label={t('fs_mgr_remove')} onPress={() => Alert.alert(t('fs_feed_remove'), item.title, [{ text: t('fs_cancel') }, { text: t('fs_confirm'), onPress: () => { void replaceFeeds(feeds.filter(x => x.url !== item.url)).catch(() => Alert.alert(t('fs_failed'))) } }])} />
        </View>
      </View>} /> : <FlatList style={styles.scroll} keyboardShouldPersistTaps="handled" data={list} extraData={active} keyExtractor={item => item.id}
      ListEmptyComponent={<Text size={14} color={c['c-350']} style={styles.empty}>{t('fs_plugin_empty')}</Text>}
      renderItem={({ item }) => {
        const name = item.mfName || item.mfPlatform || item.name
        const version = formatPluginVersion(item.version)
        const enabled = active.includes(item.id)
        const summary = status(item.id)
        const session = sourceDescription(item.id)
        const failed = enabled && !inactive && session.status === 'failed'
        const reminder = item.allowShowUpdateAlert !== false
        const update = reminder && !!versions[item.id] && isNewerMF(item.version, versions[item.id])
        const details = [item.mfPlatform !== name && item.mfPlatform, version, item.author, summary].filter(Boolean).join(' · ')
        const showDetails = () => Alert.alert(name, details || t('fs_mf_details'))
        return <View style={[styles.plugin, { borderBottomColor: c['c-border-background'] }]}>
          <TouchableOpacity style={styles.name} onPress={showDetails} accessibilityRole="button" accessibilityLabel={[name, details].filter(Boolean).join(' · ')}>
            <Text style={{ flexShrink: 1 }} size={14} numberOfLines={1} ellipsizeMode="tail" color={failed ? c['c-primary-font'] : c['c-font']}>{name}</Text>
            {!!version && <Text size={12} numberOfLines={1} color={c['c-font-label']} style={styles.version}>{version}</Text>}
            {enabled && !inactive && session.status !== 'ready' && <Text size={12} color={c['c-primary-font']}>{failed ? '!' : '…'}</Text>}
          </TouchableOpacity>
          {!!(item.origin || item.mfUrl) && <TouchableOpacity disabled={busy} accessibilityRole="button" accessibilityLabel={t(update ? 'fs_mf_upgrade' : 'fs_mf_check')} onPress={() => { void reviewUpdate(item) }} style={styles.pluginIcon}>
            <Icon name="available_updates" size={16} color={update ? c['c-primary'] : c['c-500']} />
          </TouchableOpacity>}
          <TouchableOpacity style={styles.pluginIcon} accessibilityRole="switch" accessibilityLabel={t('fs_mf_alert')} accessibilityState={{ checked: reminder }} disabled={busy}
            onPress={() => { void setUserApiAllowShowUpdateAlert(item.id, !reminder).catch(() => Alert.alert(t('fs_failed'))) }}>
            <Feather name={reminder ? 'bell' : 'bell-off'} size={15} color={reminder ? c['c-primary'] : c['c-500']} />
          </TouchableOpacity>
          {!!item.mfFields?.length && <TouchableOpacity style={styles.pluginIcon} disabled={busy} accessibilityRole="button" accessibilityLabel={t('fs_mf_config')} onPress={() => { void openConfig(item) }}>
            <Icon name="setting" size={16} color={c['c-600']} />
          </TouchableOpacity>}
          <TouchableOpacity style={styles.pluginIcon} disabled={busy} accessibilityRole="button" accessibilityLabel={t('fs_mgr_remove')} onPress={() => remove(item)}>
            <Icon name="remove" size={16} color={c['c-500']} />
          </TouchableOpacity>
        </View>
      }} />}
    {!preview && footer}
    {config && <Dialog ref={optionsDialog} bgHide={false} keyHide={!busy} closeBtn={!busy} onHide={closeConfig}>
      <View style={styles.content}>
          <Text size={16} numberOfLines={2} style={styles.title}>{config.name} · {t('fs_plugin_options')}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={{ paddingHorizontal: 15 }}>
            {config.mfFields?.map(field => <View key={field.key} style={{ marginBottom: 12 }}>
              <Text size={14}>{field.name || field.key}</Text>
              {!!field.hint && <Text size={12} color={c['c-font-label']} style={styles.hint}>{field.hint}</Text>}
              <TextInput autoCapitalize="none" autoCorrect={false} autoComplete="off" secureTextEntry={field.type === 'password' || /pass(word)?|secret|cookie|token|sessdata|api[_-]?key/i.test(field.key)} value={values[field.key] || ''} maxLength={2048}
                editable={!busy} placeholder={field.key} placeholderTextColor={c['c-350']} onChangeText={value => setValues(old => ({ ...old, [field.key]: value }))}
                style={[styles.field, { color: c['c-font'], borderColor: c['c-border-background'] }]} />
            </View>)}
          </ScrollView>
          <View style={styles.btns}>{action(t('fs_cancel'), hideConfig)}{action(t('fs_save_button'), () => { void saveConfig() })}</View>
        </View>
    </Dialog>}
  </View>
}
const styles = createStyle({
  plugin: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 10, minHeight: 43, borderBottomWidth: 0.5 },
  version: { marginLeft: 6, maxWidth: '44%', flexShrink: 0 },
  name: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', minHeight: 42, paddingRight: 3 },
  enable: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', paddingVertical: 6, columnGap: 6 },
  pluginIcon: { width: 35, height: 42, alignItems: 'center', justifyContent: 'center' },
  content: { flexShrink: 1, paddingTop: 6 },
  title: { textAlign: 'center', marginBottom: 8, paddingHorizontal: 8 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  btns: { flexDirection: 'row', justifyContent: 'center', paddingBottom: 15, paddingLeft: 15, marginTop: 10 },
  dialogBtn: { flex: 1, padding: 10, alignItems: 'center', borderRadius: 4, marginRight: 15 },
  toolbar: { paddingHorizontal: 12, paddingBottom: 3 },
  tabRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  tab: { paddingHorizontal: 6, marginRight: 10, alignItems: 'center', paddingVertical: 9, borderBottomWidth: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  btn: { marginVertical: 4 },
  urlRow: { paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', marginVertical: 6 },
  field: { minHeight: 40, marginRight: 10, paddingVertical: 5, paddingHorizontal: 7, borderBottomWidth: 1, fontSize: 14 },
  hint: { marginTop: 6, marginBottom: 4 },
  item: { paddingHorizontal: 14, paddingVertical: 5 },
  sub: { marginLeft: 25, marginBottom: 3 },
  empty: { textAlign: 'center', paddingHorizontal: 15, paddingVertical: 12 },
})
