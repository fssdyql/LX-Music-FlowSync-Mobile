import { useEffect, useRef, useState } from 'react'
import { Alert, FlatList, ScrollView, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useUserApiList } from '@/store/userApi'
import { useSettingValue } from '@/store/setting/hook'
import { getSelectedSources, setApiSources } from '@/core/apiSource'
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
  return <Dialog ref={dialog} height="78%" title={t('fs_mf_plugins')} onHide={dismiss}>
    <PluginList close={() => dialog.current?.setVisible(false)} />
  </Dialog>
}

function PluginList({ close }: { close: () => void }) {
  const engine: Engine = 'mf'
  const t = useI18n()
  const c = useTheme()
  const mf = true
  const list = useUserApiList().filter(item => (item.engine || 'lx') === engine)
  const activeEngine = useSettingValue('player.engineMode')
  useSettingValue('common.apiSources')
  const active = getSelectedSources()
  const inactive = activeEngine !== 'both' && activeEngine !== engine
  const [config, setConfig] = useState<LX.UserApi.UserApiInfo>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [versions, setVersions] = useState<Record<string, string>>({})
  const checked = useRef(new Set<string>())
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
    if (mf) void readFeeds().then(setFeeds).catch(() => {})
    return subscribeSessions(() => update(n => n + 1))
  }, [mf])
  const closeConfig = () => { setConfig(undefined); setValues({}) }
  const openConfig = async(item: LX.UserApi.UserApiInfo) => {
    if (busy) return
    try {
      const stored = await readPluginOptions(item.id)
      const selected: Record<string, string> = {}
      for (const field of item.mfFields || []) selected[field.key] = stored[field.key] ?? ''
      setValues(selected)
      setConfig(item)
    } catch { Alert.alert(t('fs_mf_options_error')) }
  }
  const saveConfig = async() => {
    if (!config || busy) return
    setBusy(true)
    try {
      await savePluginOptions(config.id, Object.values(values).some(Boolean) ? values : {})
      if (getSelectedSources().includes(config.id)) startSources([config.id])
      closeConfig()
    } catch { Alert.alert(t('fs_mf_options_error')) } finally { setBusy(false) }
  }
  useEffect(() => {
    if (!mf) return
    for (const item of list) {
      const address = item.origin || item.mfUrl
      if (!address || !item.version || !item.allowShowUpdateAlert) continue
      const key = JSON.stringify([item.id, item.version, address])
      if (checked.current.has(key)) continue
      checked.current.add(key)
      void getSourceText(address).then(raw => {
        const pkg = parsePlugin(raw, 'mf', address)
        if (isNewerMF(item.version, pkg.version)) setVersions(prev => ({ ...prev, [item.id]: pkg.version }))
      }).catch(() => {})
    }
  }, [mf, list])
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
  const read = async(address?: string) => {
    if (busy) return
    setBusy(true)
    try {
      const link = address ? resolvePluginUrl(address) : undefined
      const value = link ? await getSourceText(link) : await readSourceFile()
      if (typeof value !== 'string') return
      let feed = tab === 1
      if (mf && !feed && /^\s*[\[{]/.test(value)) {
        try { const data = JSON.parse(value.trim()); feed = !data?.script && !!data } catch {}
      }
      if (mf && feed) {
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
    {mf && <View style={styles.tabRow}>{[t('fs_mf_tab'), t('fs_sub')].map((label, i) => <TouchableOpacity
      key={label} accessibilityRole="tab" accessibilityState={{ selected: tab === i }} disabled={busy}
      onPress={() => { setTab(i); showInput(false); setUrl('') }}
      style={[styles.tab, { borderBottomColor: tab === i ? c['c-primary'] : 'transparent' }]}>
      <Text size={15} color={tab === i ? c['c-primary-font'] : c['c-font']}>{label}</Text>
    </TouchableOpacity>)}<View style={{ flex: 1 }} /><GlyphButton name="available_updates" label={t('fs_retry_init')} disabled={busy || inactive} onPress={() => startSources(list.filter(item => active.includes(item.id)).map(item => item.id))} /></View>}
    <Text size={13} color={c['c-500']} style={styles.hint}>{busy ? t('fs_import_wait') : tab ? t('fs_sub_desc') : t('fs_activate') + ' ' + list.filter(x => active.includes(x.id)).length + ' / ' + list.length}</Text>
  </View>
  const footer = <View style={[styles.footer, { borderTopColor: c['c-border-background'] }]}>
    <View style={styles.actions}>
      {buttonRow(t('fs_from_file'), () => { void read() })}
      {buttonRow(t('fs_from_url'), () => showInput(!input))}
      <View style={{ flex: 1 }} />
      {buttonRow(t('fs_close'), close)}
    </View>
    {input && <View style={styles.urlRow}>
      <TextInput value={url} editable={!busy} placeholder={t('fs_import_url_hint')} placeholderTextColor={c['c-350']} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} autoFocus keyboardType="url" style={[styles.field, { color: c['c-font'], borderColor: c['c-border-background'] }]} />
      <Button onPress={() => { void read(url.trim()) }} disabled={busy || !url.trim()}>{t('fs_import')}</Button>
    </View>}
  </View>
  if (config) return <View style={{ flex: 1, padding: 16 }}>
    <Text size={16} numberOfLines={2}>{config.name}</Text>
    <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
      {config.mfFields?.map(field => <View key={field.key} style={{ marginTop: 14 }}>
        <Text size={14}>{field.name || field.key}</Text>
        <TextInput autoCapitalize="none" autoCorrect={false} secureTextEntry={field.type === 'password'} value={values[field.key] || ''} maxLength={2048}
          editable={!busy} placeholder={field.hint || field.key} placeholderTextColor={c['c-350']} onChangeText={value => setValues(old => ({ ...old, [field.key]: value }))}
          style={[styles.field, { color: c['c-font'], borderColor: c['c-border-background'] }]} />
      </View>)}
    </ScrollView>
    <View style={styles.actions}>{buttonRow(t('fs_cancel'), closeConfig)}{buttonRow(t('fs_save'), () => { void saveConfig() })}</View>
  </View>
  return <View style={{ flex: 1, minWidth: '90%' }}>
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
      <FlatList data={preview.items} extraData={picked} keyExtractor={item => item.url} renderItem={({ item }) => <View style={styles.item}>
        <CheckBox check={picked.has(item.url)} disabled={busy} onChange={() => togglePick(item.url)}>
          <Text numberOfLines={1}>{item.name}</Text>
        </CheckBox>
        <Text numberOfLines={2} size={12} color={c['c-500']} style={styles.sub}>{[item.version, item.url.split(/[?#]/)[0]].filter(Boolean).join(' · ')}</Text>
      </View>} />
    </> : tab ? <FlatList keyboardShouldPersistTaps="handled" data={feeds} keyExtractor={item => item.url}
      ListEmptyComponent={<Text size={14} color={c['c-350']} style={styles.empty}>{t('fs_none')}</Text>}
      renderItem={({ item }) => <View style={styles.item}>
        <Text numberOfLines={1}>{item.title}</Text>
        <Text size={12} color={c['c-500']} style={styles.hint}>{item.url.split('/')[2]} · {item.count} {t('fs_feed_count')} · {new Date(item.checked).toLocaleDateString()}</Text>
        <View style={styles.actions}>
          <GlyphButton name="available_updates" disabled={busy} label={t('fs_feed_refresh')} onPress={() => { void read(item.url) }} />
          <GlyphButton name="remove" disabled={busy} label={t('fs_mgr_remove')} onPress={() => Alert.alert(t('fs_feed_remove'), item.title, [{ text: t('fs_cancel') }, { text: t('fs_confirm'), onPress: () => { void replaceFeeds(feeds.filter(x => x.url !== item.url)).catch(() => Alert.alert(t('fs_failed'))) } }])} />
        </View>
      </View>} /> : <FlatList keyboardShouldPersistTaps="handled" data={list} extraData={active} keyExtractor={item => item.id}
      ListEmptyComponent={<Text size={14} color={c['c-350']} style={styles.empty}>{t(mf ? 'fs_plugin_empty' : 'fs_source_empty')}</Text>}
      renderItem={({ item }) => {
        const name = item.mfName || item.name || item.mfPlatform
        const detail = [item.mfPlatform !== name ? item.mfPlatform : '', item.author, status(item.id)].filter(Boolean).join(' · ')
        const update = item.allowShowUpdateAlert && !!versions[item.id] && isNewerMF(item.version, versions[item.id])
        return <View style={[styles.plugin, { borderBottomColor: c['c-border-background'] }]}>
          <View style={styles.line}>
            <View style={{ flex: 1, minWidth: 0 }}><CheckBox check={active.includes(item.id)} disabled={busy} onChange={enabled => {
              const ids = getSelectedSources()
              setApiSources(enabled ? [...ids, item.id] : ids.filter(id => id !== item.id))
            }}><Text numberOfLines={1} style={{ flexShrink: 1 }}>{name}<Text size={12} color={c['c-500']}>{item.version ? '  v' + item.version : ''}</Text></Text></CheckBox></View>
            {!!(item.origin || item.mfUrl) && <TouchableOpacity disabled={busy} accessibilityRole="button" accessibilityLabel={t('fs_mf_check')} onPress={() => { void reviewUpdate(item) }} style={styles.pluginIcon}>
              <Icon name="available_updates" size={16} color={update ? c['c-primary'] : c['c-500']} />
            </TouchableOpacity>}
            <TouchableOpacity disabled={busy} onPress={() => remove(item)} accessibilityRole="button" accessibilityLabel={t('fs_mgr_remove')} style={styles.pluginIcon}><Icon name="remove" size={16} color={c['c-350']} /></TouchableOpacity>
          </View>
          {!!detail && <Text size={12} numberOfLines={1} style={styles.sub} color={c['c-500']}>{detail}</Text>}
          <View style={styles.pluginOptions}>
            <CheckBox size={0.87} check={item.allowShowUpdateAlert !== false} disabled={busy} onChange={value => { void setUserApiAllowShowUpdateAlert(item.id, value).catch(() => Alert.alert(t('fs_failed'))) }}><Text size={13}>{t('fs_mf_alert')}</Text></CheckBox>
            {update && <TouchableOpacity disabled={busy} onPress={() => { void reviewUpdate(item) }}><Text color={c['c-primary-font']} size={12}>{t('fs_mf_upgrade')} · {versions[item.id]}</Text></TouchableOpacity>}
            {!!item.mfFields?.length && <TouchableOpacity disabled={busy} accessibilityRole="button" style={styles.configBtn} onPress={() => { void openConfig(item) }}><Text size={13} color={c['c-primary-font']}>{t('fs_mf_config')}</Text></TouchableOpacity>}
          </View>
        </View>
      }} />}
    {!preview && footer}
  </View>
}
const styles = createStyle({
  plugin: { marginHorizontal: 14, paddingVertical: 4, borderBottomWidth: 0.5 },
  pluginIcon: { width: 35, height: 34, alignItems: 'center', justifyContent: 'center' },
  pluginOptions: { marginLeft: 25, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 9, minHeight: 28 },
  configBtn: { marginLeft: 'auto', paddingHorizontal: 7, paddingVertical: 5 },
  toolbar: { paddingHorizontal: 18, paddingBottom: 8 },
  footer: { paddingHorizontal: 18, paddingVertical: 8, borderTopWidth: 0.5 },
  tabRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  tab: { paddingHorizontal: 6, marginRight: 18, alignItems: 'center', paddingVertical: 9, borderBottomWidth: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  btn: { marginVertical: 4 },
  urlRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 6 },
  field: { flex: 1, minHeight: 40, marginRight: 10, paddingVertical: 5, paddingHorizontal: 7, borderBottomWidth: 1, fontSize: 14 },
  hint: { marginTop: 6, marginBottom: 4 },
  item: { paddingHorizontal: 14, paddingVertical: 5 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 34 },
  sub: { marginLeft: 25, marginBottom: 3 },
  remove: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', marginVertical: 40 },
})
