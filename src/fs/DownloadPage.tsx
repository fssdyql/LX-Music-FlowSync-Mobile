import { useEffect, useMemo, useState } from 'react'
import { Alert, FlatList, NativeModules, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { Choice, Empty, GlyphButton, PageFrame, SearchBox } from './Elements'
import { playSavedFile } from '@/core/player/player'
import { toast } from '@/utils/tools'
import { toSavedTrack } from './savedTrack'
import { cancel, currentFolder, retryFailed, initDownloads, remove, retry, snapshot, subscribe } from './downloadQueue'
import { DownloadPreferences } from './DownloadPanels'

const labels = { waiting: 'fs_dl_waiting', active: 'fs_dl_active', publishing: 'fs_dl_publishing', done: 'fs_dl_done', failed: 'fs_dl_failed', partial: 'fs_dl_partial', stopped: 'fs_dl_stopped' } as const
const category = (s: string) => s === 'done' || s === 'partial' ? 2 : s === 'stopped' || s === 'failed' ? 3 : 1
const size = (bytes: number) => bytes > 0 ? (bytes / 1048576).toFixed(1) + ' MB' : ''
export default function DownloadPage({ componentId }: { componentId: string }) {
  const t = useI18n()
  const theme = useTheme()
  const [preferences, showPreferences] = useState(false)
  const tierLabel = (tier?: string) => {
    switch (tier) {
      case 'master': return t('fs_source_quality_master')
      case 'atmos_plus': return t('fs_source_quality_atmos_plus')
      case 'atmos': return t('fs_source_quality_atmos')
      case 'hires': return 'Hi-Res'
      case 'flac24bit': return 'FLAC 24-bit'
      default: return tier?.toUpperCase() || '—'
    }
  }
  const [rows, refresh] = useState(snapshot)
  const [filter, setFilter] = useState(0)
  const [query, search] = useState('')
  const [input, show] = useState(false)
  const [expanded, select] = useState('')
  const fail = () => { Alert.alert(t('fs_media_error')) }
  useEffect(() => {
    const off = subscribe(() => refresh(snapshot()))
    void initDownloads().then(() => refresh(snapshot())).catch(fail)
    return off
  }, [])
  const visible = useMemo(() => rows.filter(r => (!filter || filter === category(r.state)) && (r.song.name + ' ' + r.song.singer).toLowerCase().includes(query.trim().toLowerCase())), [rows, filter, query])
  const clear = () => Alert.alert(t('fs_dl_clear'), t('fs_dl_clear_confirm'), [{ text: t('fs_cancel') }, { text: t('fs_confirm'), onPress: () => remove() }])
  const folder = currentFolder()
  const openFolder = (path?: string, tree?: string) => {
    void NativeModules.FsDocuments.openDownloadFolder(tree || '', path || '').catch(() => {
      Alert.alert(t('fs_folder'), t('fs_folder_view') + (path || folder?.name || 'Music / FS Music'))
    })
  }
  const failed = rows.filter(row => row.state === 'failed').length
  const retryErrors = () => {
    void retryFailed().then(count => toast(t('fs_retry_count') + count)).catch(() => Alert.alert(t('fs_dl_permission')))
  }
  const counts = [rows.length, 0, 0, 0]
  for (const row of rows) counts[category(row.state)]++
  return <PageFrame componentId={componentId} title={t('fs_downloads')} tools={<GlyphButton name="setting" label={t('fs_dl_options')} onPress={() => { showPreferences(true) }} />}>
    {preferences && <DownloadPreferences onClose={() => { showPreferences(false) }} />}
    <View style={{ marginHorizontal: 14 }}>
      <Choice items={[t('fs_all'), t('fs_progress'), t('fs_finished'), t('fs_problem')].map((s, i) => s + (counts[i] ? ' ' + counts[i] : ''))} value={filter} onChange={setFilter} />
      {input && <SearchBox text={query} set={search} />}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TouchableOpacity accessibilityLabel={t('fs_folder')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 12 }} onPress={() => openFolder(undefined, folder?.uri)}>
          <Icon name="sd-card" color={theme['c-primary']} size={16} /><Text size={13} color={theme['c-primary-font']} style={{ marginLeft: 7 }}>{folder?.name || 'Music / FS Music'}</Text>
        </TouchableOpacity>
        {!!failed && <TouchableOpacity accessibilityRole="button" style={{ paddingHorizontal: 6, paddingVertical: 10 }} onPress={retryErrors}>
          <Text color={theme['c-primary-font']} size={13}>{t('fs_failed_retry')} ({failed})</Text>
        </TouchableOpacity>}
        <GlyphButton name="search-2" label={t('fs_download_search')} active={input} onPress={() => { show(!input); search('') }} />
        <GlyphButton name="eraser" label={t('fs_dl_clear')} onPress={clear} disabled={!counts[2]} />
      </View>
    </View>
    <FlatList data={visible} extraData={expanded} keyExtractor={row => row.id} contentContainerStyle={{ paddingHorizontal: 15, paddingBottom: 24 }} ListEmptyComponent={<Empty title={t('fs_download_empty')} icon="download-2" hint={query || filter ? undefined : t('fs_empty_queue')} />} renderItem={({ item, index }) => {
      const group = category(item.state)
      const info = [item.format?.toUpperCase(), item.bitrate ? item.bitrate + ' kbps' : '', item.bits ? item.bits + ' bit' : '', item.sampleRate ? item.sampleRate / 1000 + ' kHz' : '', size(item.bytes || 0)].filter(Boolean).join(' · ')
      const openRow = expanded === item.id
      const icon = group === 1 ? 'download-2' : group === 2 ? 'play' : 'available_updates'
      const primary = () => {
        if (group === 1) { if (item.state !== 'publishing') cancel(item.id) }
        else if (group === 2) {
            const track = toSavedTrack(item)
            if (track) void playSavedFile(track).catch(fail)
            else fail()
          }
        else void retry(item.id).catch(fail)
      }
      return <View style={{ borderBottomWidth: 0.5, borderBottomColor: theme['c-border-background'], paddingVertical: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={primary} disabled={item.state === 'publishing'} accessibilityRole="button" accessibilityLabel={group === 2 ? t('fs_dl_play_here') : group === 1 ? t('fs_cancel') : t('fs_dl_retry')} style={{ width: 34, height: 48, justifyContent: 'center', alignItems: 'center', marginRight: 8 }}>
            <Icon name={item.state === 'active' ? 'close' : icon} size={19} color={theme['c-primary']} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => select(openRow ? '' : item.id)} style={{ flex: 1, paddingVertical: 5 }}>
            <Text numberOfLines={1} size={15}>{item.song.name}</Text>
            <Text size={12} color={theme['c-350']} style={{ marginTop: 4 }} numberOfLines={1}>{[item.song.singer, info || tierLabel(item.options.quality)].filter(Boolean).join(' · ')}</Text>
            <Text size={12} color={theme['c-primary-font']} style={{ marginTop: 4 }}>{t(labels[item.state])}{group === 1 ? ' ' + item.progress + '%' : ''}{item.reason ? ' · ' + t(item.reason) : ''}</Text>
            {group === 1 && <View style={{ height: 3, borderRadius: 2, backgroundColor: theme['c-border-background'], marginTop: 8 }}><View style={{ height: 3, borderRadius: 2, backgroundColor: theme['c-primary'], width: (item.progress + '%') as any }} /></View>}
          </TouchableOpacity>
          <GlyphButton name={openRow ? 'close' : 'dots-vertical'} label={t('fs_download_info')} onPress={() => select(openRow ? '' : item.id)} />
        </View>
        {openRow && <View style={{ paddingLeft: 48, paddingRight: 6, paddingVertical: 8 }}>
          <Text size={13}>{t('fs_requested')} · {tierLabel(item.options.quality)}   {t('fs_result')} · {tierLabel(item.tier)}</Text>
          {item.audio && <Text selectable size={12} style={{ marginTop: 8 }}>{item.audio}</Text>}
          {item.lyric && <Text selectable size={12} style={{ marginTop: 5 }}>{item.lyric}</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
            {item.audio && <TouchableOpacity style={{ paddingVertical: 10 }} onPress={() => openFolder(item.audio, item.options.folder?.uri)}><Text size={13} color={theme['c-primary-font']}>{t('fs_folder')}</Text></TouchableOpacity>}
            {item.lyric && <TouchableOpacity style={{ padding: 10 }} onPress={() => openFolder(item.lyric, item.options.folder?.uri)}><Text size={13} color={theme['c-primary-font']}>{t('fs_dl_locate')}</Text></TouchableOpacity>}
            <View style={{ flex: 1 }} />
            {group !== 1 && <TouchableOpacity style={{ padding: 10 }} onPress={() => remove(item.id)}><Text size={13}>{t('fs_dl_remove')}</Text></TouchableOpacity>}
          </View>
        </View>}
      </View>
    }} />
  </PageFrame>
}
