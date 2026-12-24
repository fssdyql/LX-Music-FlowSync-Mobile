import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Alert, ScrollView, TouchableOpacity, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import Slider from '@/screens/Home/Views/Setting/components/Slider'
import Button from '@/screens/Home/Views/Setting/components/Button'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { createDownloadRequest, type DownloadRequest } from '@/core/engines/resolve'
import { subscribeSessions } from '@/core/engines/runtime'
import { qualityOrder } from '@/core/engines/strategy'
import { downloadChoices, probeDownloadQualities } from './downloadQualities'
import { requestDownloadDetails } from './txDownload'
import { createSizeLookup, listedSize, type DownloadSizes } from './downloadSizes'
import { chooseFolder, downloadConcurrency, type DownloadOptions, initDownloads, saveOptions, enqueueMany } from './downloadQueue'
import { useFilePicker, type FileTarget } from './useFilePicker'
import SettingsDialogActions from './SettingsDialogActions'

export interface DownloadHandle { show: (song?: LX.Music.MusicInfo | readonly LX.Music.MusicInfo[]) => void }
type Song = LX.Music.MusicInfoOnline
interface CloseProps { onClose: () => void }
const ascending = [...qualityOrder].reverse()

function useQualityLabels() {
  const t = useI18n()
  const labels: Partial<Record<LX.Quality, string>> = {
    '128k': '128K',
    '320k': '320K',
    flac: 'FLAC',
    flac24bit: 'FLAC 24-bit',
    hires: 'Hi-Res',
    master: t('fs_source_quality_master'),
    atmos: t('fs_source_quality_atmos'),
    atmos_plus: t('fs_source_quality_atmos_plus'),
  }
  return (tier: LX.Quality) => labels[tier] ?? tier.toUpperCase()
}

function QualityList({ tiers, selected, select, song, sizes, disabled, unavailable = [], pending = [] }: {
  tiers: LX.Quality[]
  selected?: LX.Quality
  select: (tier: LX.Quality) => void
  song?: Song
  sizes?: DownloadSizes
  disabled: boolean
  unavailable?: LX.Quality[]
  pending?: LX.Quality[]
}) {
  const label = useQualityLabels()
  const t = useI18n()
  return <>{ascending.filter(tier => tiers.includes(tier) || unavailable.includes(tier)).map(tier => {
    const missing = unavailable.includes(tier)
    const measured = sizes?.[tier]
    const fallback = measured === null ? t('fs_dl_size_unknown') : measured ?? '…'
    const size = song && (listedSize(song, tier) ?? (missing || pending.includes(tier) ? undefined : fallback))
    const note = missing ? t('fs_dl_unconfirmed') : pending.includes(tier) ? t('fs_dl_verify_later') : ''
    return <View key={tier} style={styles.row}>
      <CheckBox compact need size={0.94} disabled={disabled || missing} check={tier === selected} onChange={() => { select(tier) }}
        label={label(tier) + (size ? ' (' + size + ')' : '') + (note ? ' · ' + note : '')} />
    </View>
  })}</>
}

function useDownloadOptions() {
  const dialog = useRef<DialogType>(null)
  const [options, setOptions] = useState<DownloadOptions>()
  const [busy, setBusy] = useState(false)
  const close = () => { dialog.current?.setVisible(false) }
  useEffect(() => {
    let live = true
    dialog.current?.setVisible(true)
    void initDownloads().then(value => { if (live) setOptions({ ...value }) }).catch(() => {
      if (live) { close(); Alert.alert(global.i18n.t('fs_failed')) }
    })
    return () => { live = false }
  }, [])
  const update = (patch: Partial<DownloadOptions>) => { setOptions(prev => prev && ({ ...prev, ...patch })) }
  return { dialog, options, update, busy, setBusy, close }
}

function StartDownload({ songs, onClose }: CloseProps & { songs: Song[] }) {
  const t = useI18n()
  const theme = useTheme()
  const { dialog, options, busy, setBusy, close } = useDownloadOptions()
  const original = songs.length === 1 ? songs[0] : undefined
  const [song, setSong] = useState(original)
  const [confirmed, setConfirmed] = useState<LX.Quality[]>([])
  const [checking, setChecking] = useState(!!original)
  const [sizes, setSizes] = useState<DownloadSizes>({})
  const [revision, reload] = useState(0)
  const request = useRef<DownloadRequest>()
  const [choice, choose] = useState<LX.Quality>()
  useEffect(() => {
    if (!original) return
    let live = true
    let sizeLookup: ReturnType<typeof createSizeLookup> | undefined
    setConfirmed([])
    setSizes({})
    setChecking(true)
    const details = requestDownloadDetails(original)
    const cancel = () => {
      if (!live) return
      live = false
      request.current = undefined
      details?.cancel()
      sizeLookup?.cancel()
    }
    const unsubscribe = subscribeSessions(() => { cancel(); reload(n => n + 1) })
    const check = async() => {
      const track = details ? await details.promise : original
      if (!live) return
      setSong(track)
      sizeLookup = createSizeLookup(track, (tier, size) => {
        if (live) setSizes(prev => ({ ...prev, [tier]: size }))
      })
      request.current = createDownloadRequest()
      await probeDownloadQualities(track, request.current, () => live, setConfirmed, (tier, url) => {
        void sizeLookup?.lookup(tier, url)
      })
    }
    void check().finally(() => { if (live) setChecking(false) })
    return () => { unsubscribe(); cancel() }
  }, [original, revision])
  const { tiers, pending, unavailable } = song
    ? downloadChoices(song, confirmed, global.lx.qualityList?.[song.source] ?? [], checking)
    : { tiers: qualityOrder, pending: [], unavailable: [] }
  const wanted = choice ?? options?.quality
  const selected = wanted && tiers.includes(wanted) ? wanted : checking || choice ? undefined : confirmed[0] ?? tiers[0]
  const save = async() => {
    if (!options || !selected || busy) return
    setBusy(true)
    try {
      const key = await enqueueMany(song ? [song] : songs, { ...options, quality: selected }, request.current)
      toast(t(key))
      if (key === 'fs_dl_queued') close()
    } catch { Alert.alert(t('fs_failed')) } finally { setBusy(false) }
  }
  return <Dialog ref={dialog} title={t('fs_dl_confirm')} onHide={onClose} keyHide={!busy} bgHide={!busy} closeBtn={!busy}>
    <View style={styles.startContent}>
      <Text size={14} style={styles.title} numberOfLines={1}>{song ? song.name + (song.singer ? ' · ' + song.singer : '') : t('fs_download') + ' × ' + songs.length}</Text>
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        <QualityList tiers={tiers} song={song} sizes={sizes} selected={selected} select={choose} pending={pending} unavailable={unavailable} disabled={busy || !options} />
        {checking && <Text size={12} color={theme['c-font-label']}>{t('fs_mf_checking')}</Text>}
        {!checking && (!tiers.length || unavailable.length > 0 || pending.length > 0) && <View style={styles.retry}>
          {!tiers.length && <Text size={13}>{t('fs_mf_unavailable')}</Text>}
          <TouchableOpacity disabled={busy} accessibilityRole="button" onPress={() => { reload(n => n + 1) }} style={styles.retryButton}>
            <Text size={13} color={theme['c-primary-font']}>{t('fs_mf_retry')}</Text>
          </TouchableOpacity>
        </View>}
      </ScrollView>
    </View>
    <SettingsDialogActions cancel={{ label: t('fs_cancel'), onPress: close, disabled: busy }}
      confirm={{ label: t('fs_confirm'), onPress: () => { void save() }, disabled: busy || !options || !selected }} />
  </Dialog>
}

export function DownloadPreferences({ onClose }: CloseProps) {
  const t = useI18n()
  const theme = useTheme()
  const label = useQualityLabels()
  const { dialog, options, update, busy, setBusy, close } = useDownloadOptions()
  const [expanded, expand] = useState(false)
  const { choose, picker } = useFilePicker()
  const save = async() => {
    if (busy || !options) return
    setBusy(true)
    try {
      await saveOptions(options)
      toast(t('fs_dl_saved_settings'))
      close()
    } catch { Alert.alert(t('fs_failed')) } finally { setBusy(false) }
  }
  const pickFolder = async({ oem, localPath }: FileTarget) => {
    if (!options || busy) return
    setBusy(true)
    try {
      const folder = localPath ? { uri: localPath, name: localPath } : await chooseFolder(options.folder, oem)
      if (folder) update({ folder })
    } catch { Alert.alert(t('fs_dl_permission')) } finally { setBusy(false) }
  }
  const setConcurrency = (maxConcurrent: number) => { update({ maxConcurrent }) }
  const heading = (title: string) => <Text size={14} style={styles.heading} color={theme['c-font-label']}>{title}</Text>
  const flag = (key: 'embedCover' | 'embed' | 'sidecar' | 'translation' | 'roma' | 'awlrc' | 'allowFallback', title: string) => options && (
    <CheckBox compact size={0.94} check={options[key]} disabled={busy} label={title} marginBottom={6} onChange={value => { update({ [key]: value }) }} />
  )
  return <Dialog ref={dialog} onHide={onClose} title={t('fs_dl_options')} bgHide={false} keyHide={!busy} closeBtn={!busy}>
    <View style={styles.content}>
      {options && <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        <TouchableOpacity disabled={busy} accessibilityRole="button" accessibilityState={{ expanded }} style={styles.qualityHeader} onPress={() => { expand(!expanded) }}>
          <Text size={14}>{t('fs_dl_quality')}</Text>
          <Text size={14} color={theme['c-font-label']}>{label(options.quality)} {expanded ? '▴' : '▾'}</Text>
        </TouchableOpacity>
        {expanded && <QualityList tiers={qualityOrder} selected={options.quality} disabled={busy} select={quality => { update({ quality }); expand(false) }} />}
        {flag('allowFallback', t('fs_convert'))}
        <Text color={theme['c-font-label']} size={12}>{t(options.allowFallback ? 'fs_dl_size' : 'fs_dl_strict_note')}</Text>
        {heading(t('fs_dl_max_concurrent') + ' · ' + options.maxConcurrent)}
        <View style={styles.concurrency}>
          <Text size={12} color={theme['c-font-label']}>{downloadConcurrency.min}</Text>
          <Slider
            accessibilityLabel={t('fs_dl_max_concurrent')} disabled={busy}
            minimumValue={downloadConcurrency.min} maximumValue={downloadConcurrency.max} step={1}
            value={options.maxConcurrent} onValueChange={setConcurrency} onSlidingComplete={setConcurrency}
          />
          <Text size={12} color={theme['c-font-label']}>{downloadConcurrency.max}</Text>
        </View>
        {heading(t('fs_dl_name_order'))}
        <CheckBox compact size={0.94} need check={options.artistFirst} disabled={busy} label={t('fs_dl_rename')} marginBottom={6} onChange={() => { update({ artistFirst: true }) }} />
        <CheckBox compact size={0.94} need check={!options.artistFirst} disabled={busy} label={t('fs_dl_name_title')} onChange={() => { update({ artistFirst: false }) }} />
        {heading(t('fs_dl_format'))}
        {flag('sidecar', t('fs_save_lyric'))}
        {flag('embed', t('fs_tag_lyric'))}
        {(options.sidecar || options.embed) && <View style={styles.indent}>
          {flag('translation', t('fs_translation'))}
          {flag('roma', t('fs_dl_roma'))}
          {flag('awlrc', t('fs_awlrc'))}
        </View>}
        {flag('embedCover', t('fs_embed_cover'))}
        {heading(t('fs_dl_dir'))}
        <Text selectable size={13}>{options.folder?.name ?? 'Music / FS Music'}</Text>
        <View style={styles.tools}>
          <Button disabled={busy} onPress={() => { choose({ title: t('fs_choose_folder'), dirOnly: true }, target => { void pickFolder(target) }) }}>{t('fs_choose_folder')}</Button>
          {!!options.folder && <Button disabled={busy} onPress={() => { update({ folder: undefined }) }}>{t('fs_restore_folder')}</Button>}
        </View>
        {options.sidecar && !options.folder && <Text size={12} color={theme['c-font-label']}>{t('fs_dl_lrc_loc')}</Text>}
      </ScrollView>}
    </View>
    {picker}
    <SettingsDialogActions cancel={{ label: t('fs_cancel'), onPress: close, disabled: busy }}
      confirm={{ label: t('fs_save_button'), onPress: () => { void save() }, disabled: busy || !options }} />
  </Dialog>
}

export const DownloadDialog = forwardRef<DownloadHandle>((_, ref) => {
  const [songs, select] = useState<Song[]>()
  const t = useI18n()
  useImperativeHandle(ref, () => ({
    show(info) {
      if (!info) { select([]); return }
      const all: readonly LX.Music.MusicInfo[] = Array.isArray(info) ? info : [info as LX.Music.MusicInfo]
      const online = all.filter((s): s is Song => s.source !== 'local')
      if (online.length) select(online)
      else toast(t('fs_mf_unavailable'))
    },
  }), [t])
  if (!songs) return null
  const onClose = () => { select(undefined) }
  return songs.length ? <StartDownload key={songs[0].id + ':' + songs.length} songs={songs} onClose={onClose} /> : <DownloadPreferences onClose={onClose} />
})

const styles = createStyle({
  startContent: { flexShrink: 1, width: 274, maxWidth: '100%', paddingTop: 9, paddingHorizontal: 15 },
  content: { flexShrink: 1, minWidth: '85%', paddingTop: 12, paddingHorizontal: 15 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  title: { marginBottom: 5 },
  row: { paddingVertical: 1 },
  retry: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  retryButton: { paddingVertical: 5, paddingRight: 10 },
  heading: { marginTop: 12, marginBottom: 7 },
  concurrency: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  indent: { paddingLeft: 20 },
  qualityHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', paddingBottom: 10 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingVertical: 6 },
})
