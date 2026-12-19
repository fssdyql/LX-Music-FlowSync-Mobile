import { useFilePicker, type FileTarget } from './useFilePicker'
import { useEffect, useMemo, useState } from 'react'
import { Alert, SectionList, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { documents } from './backup'
import { readHistory, replaceHistory, subscribeHistory } from './history'
import { parseHistory, serializeHistory, type PlayHistoryRecord } from './historyFormat'
import { Empty, GlyphButton, PageFrame, SearchBox } from './Elements'

export default function HistoryPage({ componentId }: { componentId: string }) {
  const c = useTheme()
  const t = useI18n()
  const [rows, setRows] = useState(readHistory)
  const [text, setText] = useState('')
  const [search, show] = useState(false)
  useEffect(() => subscribeHistory(() => setRows([...readHistory()])), [])
  const fail = () => { Alert.alert(t('fs_failed')) }
  const { choose, picker } = useFilePicker()
  const load = () => choose({ title: t('fs_import'), filter: ['json'] }, target => { void importFile(target).catch(fail) })
  const importFile = async({ oem, localPath }: FileTarget) => {
    const file = await documents.select('', null, null, false, oem, localPath ?? null)
    if (typeof file !== 'string') return
    const data = parseHistory(file)
    Alert.alert(t('fs_import'), String(data.length), [{ text: t('fs_cancel'), style: 'cancel' }, { text: t('fs_merge'), onPress: () => { void replaceHistory(data, true).catch(fail) } }, { text: t('fs_replace'), onPress: () => { void replaceHistory(data, false).catch(fail) } }])
  }
  const save = () => choose({ title: t('fs_export'), dirOnly: true }, ({ oem, localPath }) => {
    void documents.select('lx-play-history-' + new Date().toISOString().slice(0, 10) + '.json', serializeHistory(readHistory()), null, false, oem, localPath ?? null).catch(fail)
  })
  const clear = () => Alert.alert(t('fs_emptyHistory'), '', [{ text: t('fs_cancel') }, { text: t('fs_confirm'), onPress: () => { void replaceHistory([], false).catch(fail) } }])
  const sections = useMemo(() => {
    const grouped = new Map<string, PlayHistoryRecord[]>()
    const filter = text.trim().toLowerCase()
    for (const row of rows) {
      if (filter && !(row.name + ' ' + row.singer).toLowerCase().includes(filter)) continue
      const key = new Date(row.startedAt).toLocaleDateString()
      if (!grouped.has(key)) grouped.set(key, [])
      grouped.get(key)!.push(row)
    }
    return [...grouped].map(([title, data]) => ({ title, data }))
  }, [rows, text])
  const [day, setDay] = useState('')
  const pos = sections.findIndex(section => section.title === day)
  const filtered = pos < 0 ? sections : [sections[pos]]
  const visibleRecords = filtered.flatMap(section => section.data)
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const showDay = (title: string) => title === today.toLocaleDateString() ? t('fs_today') : title === yesterday.toLocaleDateString() ? t('fs_yesterday') : title
  return <PageFrame title={t('fs_history')} componentId={componentId} tools={<GlyphButton name="search-2" active={search} label={t('fs_find')} onPress={() => { setText(''); setDay(''); show(!search) }} />}>
    {search && <View style={{ paddingHorizontal: 15 }}><SearchBox text={text} set={value => { setDay(''); setText(value) }} /></View>}
    <View style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 0.5, borderBottomColor: c['c-border-background'], paddingHorizontal: 12 }}>
      <TouchableOpacity disabled={pos + 1 >= sections.length} accessibilityLabel={t('fs_h_older')} style={{ padding: 11 }} onPress={() => setDay(sections[pos + 1]?.title || '')}>
        <Icon name="chevron-left" size={18} color={pos + 1 >= sections.length ? c['c-350'] : c['c-font']} />
      </TouchableOpacity>
      <TouchableOpacity style={{ flex: 1, paddingVertical: 9 }} onPress={() => setDay(pos < 0 ? sections[0]?.title || '' : '')}>
        <Text numberOfLines={1} style={{ textAlign: 'center' }}>{pos < 0 ? t('fs_all') : showDay(day)}</Text>
      </TouchableOpacity>
      <TouchableOpacity disabled={pos < 0} accessibilityLabel={t('fs_h_newer')} style={{ padding: 11 }} onPress={() => setDay(sections[pos - 1]?.title || '')}>
        <Icon name="chevron-right" size={18} color={pos < 0 ? c['c-350'] : c['c-font']} />
      </TouchableOpacity>
    </View>
    <View style={{ paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center' }}>
      <Text numberOfLines={2} style={{ flex: 1 }} size={13} color={c['c-500']}>{visibleRecords.length} {t('fs_songs')} · {Math.floor(visibleRecords.reduce((a, x) => a + x.durationMs, 0) / 60000)} {t('fs_minutes')}</Text>
      <GlyphButton name="add_folder" label={t('fs_import')} onPress={() => { load() }} />
      <GlyphButton name="share" label={t('fs_export')} disabled={!rows.length} onPress={save} />
      <GlyphButton name="eraser" label={t('fs_clear')} disabled={!rows.length} onPress={clear} />
    </View>
    {picker}
    <SectionList sections={filtered} stickySectionHeadersEnabled keyExtractor={item => item.recordId} ListEmptyComponent={<Empty icon="music_time" title={t('fs_none')} hint={text ? undefined : t('fs_empty_plays')} />} renderSectionHeader={({ section }) => <View style={{ backgroundColor: c['c-content-background'], paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: c['c-border-background'] }}>
      <Text size={13} color={c['c-primary-font']} >{showDay(section.title)}  ·  {section.data.length}</Text>
    </View>} renderItem={({ item }) => {
      const date = new Date(item.startedAt)
      const sec = Math.floor(item.durationMs / 1000)
      return <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, minHeight: 58, paddingVertical: 7, borderBottomColor: c['c-border-background'], borderBottomWidth: 0.5 }}>
        <Text size={12} color={c['c-350']} style={{ width: 48, fontVariant: ['tabular-nums'] }}>{String(date.getHours()).padStart(2, '0')}:{String(date.getMinutes()).padStart(2, '0')}</Text>
        <View style={{ flex: 1, paddingRight: 10 }}><Text numberOfLines={1} size={15}>{item.name}</Text><Text numberOfLines={1} size={12} color={c['c-350']} style={{ marginTop: 4 }}>{item.singer}  ·  {item.source.toUpperCase()}</Text></View>
        <Text size={12} style={{ minWidth: 44, textAlign: 'right', fontVariant: ['tabular-nums'] }} color={c['c-500']}>{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</Text>
      </View>
    }} />
  </PageFrame>
}
