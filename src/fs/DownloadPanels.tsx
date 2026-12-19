import { useFilePicker, type FileTarget } from './useFilePicker'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import CheckBox from '@/components/common/CheckBox'
import Button from '@/screens/Home/Views/Setting/components/Button'
import SubTitle from '@/screens/Home/Views/Setting/components/SubTitle'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { pop } from '@/navigation/utils'
import { toast } from '@/utils/tools'
import Text from '@/components/common/Text'
import { requestMusicUrl } from '@/core/engines/resolve'
import { subscribeSessions } from '@/core/engines/runtime'
import { probeDownloadQualities } from './downloadQualities'
import { qualityOrder } from '@/core/engines/strategy'
import { chooseFolder, type DownloadOptions, initDownloads, saveOptions, enqueueMany } from './downloadQueue'
import { PageFrame } from './Elements'
import { openLibrary } from './LibraryRoute'

export interface DownloadHandle { show: (song?: LX.Music.MusicInfo | readonly LX.Music.MusicInfo[]) => void }
type Song = LX.Music.MusicInfoOnline
function Form({ songs, isBatch, close }: { songs?: Song[], isBatch?: boolean, close: () => void }) {
  const song = !isBatch && songs?.length === 1 ? songs[0] : undefined
  const [tiers, setTiers] = useState<LX.Quality[]>(song ? [] : qualityOrder)
  const [checking, setChecking] = useState(!!song)
  const [revision, reload] = useState(0)
  useEffect(() => {
    if (!song) return
    let live = true
    setTiers([])
    setChecking(true)
    const unsubscribe = subscribeSessions(() => { live = false; reload(n => n + 1) })
    void probeDownloadQualities(song, requestMusicUrl, () => live, setTiers).finally(() => { if (live) setChecking(false) })
    return () => { live = false; unsubscribe() }
  }, [song, revision])
  const t = useI18n()
  const c = useTheme()
  const [value, change] = useState<DownloadOptions>()
  const [busy, setBusy] = useState(false)
  const fail = () => Alert.alert(t('fs_failed'))
  useEffect(() => {
    let live = true
    void initDownloads().then(v => { if (live) change({ ...v }) }).catch(fail)
    return () => { live = false }
  }, [])
  const { choose, picker } = useFilePicker()
  if (!value) return null
  const opts = tiers.length && !tiers.includes(value.quality) ? { ...value, quality: tiers[0] } : value
  const pickFolder = async({ oem, localPath }: FileTarget) => {
    if (busy) return
    setBusy(true)
    try {
      const folder = localPath ? { uri: localPath, name: localPath } : await chooseFolder(opts.folder, oem)
      if (folder) change({ ...opts, folder })
    } catch { Alert.alert(t('fs_dl_permission')) } finally { setBusy(false) }
  }
  const labels: Partial<Record<LX.Quality, string>> = {
    '128k': t('fs_dl_128'), '320k': t('fs_dl_320'), flac: t('fs_dl_flac'), flac24bit: 'FLAC 24-bit', hires: 'Hi-Res',
    master: t('fs_source_quality_master'), atmos: t('fs_source_quality_atmos'), atmos_plus: t('fs_source_quality_atmos_plus'),
  }
  const save = async() => {
    if (busy || !tiers.includes(opts.quality)) return
    setBusy(true)
    try {
      if (songs) {
        const key = await enqueueMany(songs, opts)
        toast(t(key))
        if (key !== 'fs_dl_queued') return
      } else {
        await saveOptions(opts)
        toast(t('fs_dl_saved_settings'))
      }
      close()
    } catch { fail() } finally { setBusy(false) }
  }
  const update = (patch: Partial<DownloadOptions>) => change(prev => prev && ({ ...prev, ...patch }))
  const flag = (key: 'embedCover' | 'embed' | 'sidecar' | 'translation' | 'awlrc' | 'allowFallback', label: string) => (
    <CheckBox check={opts[key]} disabled={busy} label={label} marginBottom={8} onChange={flag => update({ [key]: flag })} />
  )
  return <>
    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingTop: 14, paddingRight: 14 }} keyboardShouldPersistTaps="handled">
      <SubTitle title={t('fs_dl_quality')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {tiers.map(tier => <View key={tier} style={{ minWidth: 125, width: '50%', paddingRight: 4 }}>
            <CheckBox need check={opts.quality === tier} onChange={() => update({ quality: tier })} marginBottom={9} label={labels[tier] || tier.toUpperCase()} />
          </View>)}
        </View>
        {checking && <Text size={12} color={c['c-font-label']}>{t('fs_mf_checking')}</Text>}
        {!checking && !tiers.length && <View><Text>{t('fs_mf_unavailable')}</Text>
          <Button onPress={() => reload(n => n + 1)}>{t('fs_mf_retry')}</Button></View>}
        {flag('allowFallback', t('fs_convert'))}
        <Text color={c['c-font-label']} size={12}>{t(opts.allowFallback ? 'fs_dl_size' : 'fs_dl_strict_note')}</Text>
      </SubTitle>
      <SubTitle title={t('fs_dl_name_order')}>
        <CheckBox check={opts.artistFirst} need label={t('fs_dl_rename')} marginBottom={8} onChange={() => update({ artistFirst: true })} />
        <CheckBox check={!opts.artistFirst} need label={t('fs_dl_name_title')} onChange={() => update({ artistFirst: false })} />
      </SubTitle>
      <SubTitle title={t('fs_dl_format')}>
        {flag('sidecar', t('fs_save_lyric'))}
        {flag('embed', t('fs_tag_lyric'))}
        {flag('embedCover', t('fs_embed_cover'))}
        {(opts.sidecar || opts.embed) && <>
          {flag('translation', t('fs_translation'))}
          {flag('awlrc', t('fs_awlrc'))}
        </>}
      </SubTitle>
      <SubTitle title={t('fs_dl_dir')}>
        <Text selectable size={13} color={c['c-font-label']}>{opts.folder?.name || 'Music / FS Music'}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 }}>
          <Button disabled={busy} onPress={() => choose({ title: t('fs_choose_folder'), dirOnly: true }, target => { void pickFolder(target) })}>{t('fs_choose_folder')}</Button>
          {!!opts.folder && <Button disabled={busy} onPress={() => update({ folder: undefined })}>{t('fs_restore_folder')}</Button>}
        </View>
        {opts.sidecar && !opts.folder && <Text size={12} color={c['c-font-label']}>{t('fs_dl_lrc_loc')}</Text>}
      </SubTitle>
    </ScrollView>
    {picker}
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingVertical: 12, paddingLeft: 10 }}>
      <Button onPress={close} disabled={busy}>{t('fs_cancel')}</Button>
      <Button onPress={() => { void save() }} disabled={busy || !tiers.length}>{t(songs ? 'fs_dl_confirm' : 'fs_confirm')}</Button>
    </View>
  </>
}

export function DownloadPreferences({ componentId }: { componentId: string }) {
  const t = useI18n()
  return <PageFrame componentId={componentId} title={t('fs_dl_options')}><Form close={() => { void pop(componentId) }} /></PageFrame>
}

export const DownloadDialog = forwardRef<DownloadHandle>((_, ref) => {
  const [selection, select] = useState<{ songs: Song[], isBatch: boolean }>()
  const songs = selection?.songs
  const dialog = useRef<DialogType>(null)
  const t = useI18n()
  useImperativeHandle(ref, () => ({ show(info) {
    if (!info) { openLibrary('options'); return }
    const all: readonly LX.Music.MusicInfo[] = Array.isArray(info) ? info : [info as LX.Music.MusicInfo]
    const online = all.filter((s): s is Song => s.source !== 'local')
    if (online.length) select({ songs: online, isBatch: Array.isArray(info) })
    else toast(t('fs_mf_unavailable'))
  } }), [t])
  useEffect(() => { if (songs) dialog.current?.setVisible(true) }, [songs])
  if (!songs) return null
  const song = songs[0]
  return <Dialog ref={dialog} height="78%" title={t('fs_dl_confirm')} onHide={() => select(undefined)}>
    <View style={{ flex: 1, minWidth: '90%' }}>
      <Text size={16} numberOfLines={1} style={{ paddingHorizontal: 15, paddingTop: 14 }}>{songs.length > 1 ? t('fs_download') + ' × ' + songs.length : song.name + (song.singer ? ' · ' + song.singer : '')}</Text>
      <Form key={song.id + ':' + songs.length + ':' + selection?.isBatch} songs={songs} isBatch={selection?.isBatch} close={() => dialog.current?.setVisible(false)} />
    </View>
  </Dialog>
})
