import { useMemo, useState } from 'react'
import { Alert, ScrollView, TextInput, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { filterControls } from './equalizer'
import { AudioSlider } from '@/screens/Home/Views/Setting/settings/Player/AudioTransitions'
import { defaultFx, filterTypes, frequencies, gains, newBand, parseEffects, parsePresets, type Band, type Effects, type Preset } from '@/config/audioEffects'
import { Caption, Choice, Empty, GlyphButton, Group, PageFrame, RowItem, Toggle, Tool } from './Elements'

const shapes = [
  [], [1, 2, 2, -1, -2, 1, 3, 3, 2, 1], [5, 4, 3, 1, -2, -1, 2, 4, 5, 4],
  [3, 2, 2, 0, 0, 0, -1, -2, 2, 3], [-3, -2, -1, 1, 3, 4, 4, 2, 0, -1], [6, 5, 4, 3, 1, 0, 0, 0, 0, 0],
]

function Options({ labels, value, choose }: { labels: string[], value: number, choose: (n: number) => void }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 4, columnGap: 14 }}>
    {labels.map((label, i) => <CheckBox key={i} need check={i === value} marginBottom={8} label={label} onChange={() => { if (i !== value) choose(i) }} />)}
  </View>
}
export default function EffectsPage({ componentId }: { componentId: string }) {
  const c = useTheme()
  const t = useI18n()
  const [tab, setTab] = useState(0)
  const [name, setName] = useState('')
  const [band, setBand] = useState(0)
  const value = useSettingValue('player.audioEffects')
  const saved = useSettingValue('player.audioPresets')
  const fx = useMemo(() => parseEffects(value), [value])
  const presets = useMemo(() => parsePresets(saved), [saved])
  const apply = (patch: Partial<Effects>) => updateSetting({ 'player.audioEffects': JSON.stringify({ ...fx, ...patch }) })
  const save = (items: Preset[]) => updateSetting({ 'player.audioPresets': JSON.stringify(items) })
  const selected = Math.min(fx.bands.length - 1, band)
  const current = fx.bands[selected]
  const modify = (patch: Partial<Band>) => apply({ bands: fx.bands.map((x, i) => i === selected ? { ...x, ...patch } : x) })
  const shape = shapes.findIndex(s => frequencies.every((hz, i) => fx[('hz' + hz) as keyof Effects] === (s[i] || 0)))
  const reset = () => Alert.alert(t('fs_reset'), '', [{ text: t('fs_cancel') }, { text: t('fs_confirm'), onPress: () => { apply(defaultFx()); setBand(0) } }])
  const store = () => {
    const title = name.trim()
    if (!title) return
    const old = presets.find(x => x.name === title)
    const commit = () => {
      save([{ ...fx, id: old?.id || String(Date.now()), name: title }, ...presets.filter(x => x.name !== title)])
      setName('')
    }
    if (old) Alert.alert(t('fs_replace'), title, [{ text: t('fs_cancel') }, { text: t('fs_confirm'), onPress: commit }])
    else commit()
  }
  return <PageFrame componentId={componentId} title={t('fs_audio')} tools={<GlyphButton name="back-2" label={t('fs_reset')} onPress={reset} />}>
    <View style={{ marginHorizontal: 14 }}><Choice items={[t('fs_space_tab'), t('fs_eq'), t('fs_filter_tab'), t('fs_presets_tab')]} value={tab} onChange={setTab} /></View>
    <ScrollView key={tab} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
      {tab === 0 && <>
        <Caption>{t('fs_room')}</Caption>
        <Group>
          <Options labels={t('fs_room_modes').split('|')} value={fx.room} choose={room => apply({ room })} />
          {fx.room > 0 && <>
            <AudioSlider label={t('fs_foreground')} value={fx.mainGain} min={0} max={1} step={0.01} onChange={mainGain => apply({ mainGain })} />
            <AudioSlider label={t('fs_wet')} value={fx.sendGain} min={0} max={1} step={0.01} onChange={sendGain => apply({ sendGain })} />
          </>}
        </Group>
        <Caption>{t('fs_space_tab')}</Caption>
        <Group>
          <RowItem glyph="volume-higt" label={t('fs_surround')} last={!fx.pan}><Toggle value={fx.pan} set={pan => apply({ pan })} /></RowItem>
          {fx.pan && <>
            <AudioSlider label={t('fs_width')} min={0} max={1} step={0.01} value={fx.width} onChange={width => apply({ width })} />
            <AudioSlider label={t('fs_speed')} min={0} max={1} step={0.01} value={fx.speed} onChange={speed => apply({ speed })} />
          </>}
        </Group>
      </>}
      {tab === 1 && <>
        <RowItem glyph="slider" label={t('fs_eq')} last><Toggle value={fx.eq} set={eq => apply({ eq })} /></RowItem>
        <View style={{ flexDirection: 'row', minHeight: 126, paddingVertical: 9, borderBottomColor: c['c-border-background'], borderBottomWidth: 0.5 }}>
          {frequencies.map(hz => {
            const gain = fx[('hz' + hz) as keyof Effects] as number
            return <View key={hz} style={{ flex: 1, alignItems: 'center' }}>
              <Text size={10} color={c['c-primary-font']}>{gain > 0 ? '+' : ''}{gain}</Text>
              <View style={{ width: '100%', height: 76, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ height: 1, width: '100%', backgroundColor: c['c-border-background'] }} />
                <View style={{ position: 'absolute', top: 37 - Math.max(0, gain) * 3, height: Math.max(2, Math.abs(gain) * 3), width: 7, borderRadius: 1, backgroundColor: fx.eq ? c['c-primary'] : c['c-350'] }} />
              </View>
              <Text size={10}>{hz >= 1000 ? hz / 1000 + 'k' : String(hz)}</Text>
            </View>
          })}
        </View>
        <Caption>{t('fs_eq_styles')}</Caption>
        <Options labels={t('fs_eq_modes').split('|')} value={shape} choose={i => apply({ ...gains(shapes[i]), eq: true })} />
        <Group>{frequencies.map(hz => {
          const k = ('hz' + hz) as keyof ReturnType<typeof gains>
          return <AudioSlider editable key={k} label={(hz >= 1000 ? hz / 1000 + ' kHz' : hz + ' Hz')} value={fx[k]} min={-12} max={12} step={0.5} unit=" dB" onChange={v => apply({ [k]: v, eq: true })} />
        })}</Group>
      </>}
      {tab === 2 && <>
        <RowItem glyph="slider" label={t('fs_filter_title')} last><Toggle value={fx.advanced} set={advanced => apply({ advanced })} /></RowItem>
        <Group><AudioSlider editable label={t('fs_preamp')} min={-18} max={6} step={0.5} unit=" dB" value={fx.preamp} onChange={preamp => apply({ preamp })} /></Group>
        <Caption>{t('fs_band')} · {fx.bands.length}</Caption>
        <Options labels={fx.bands.map((_, i) => String(i + 1))} value={selected} choose={setBand} />
        {current && <Group key={String(selected) + ':' + current.type}>
          <Options labels={t('fs_filters').split('|')} value={filterTypes.indexOf(current.type)} choose={i => modify({ type: filterTypes[i] })} />
          <AudioSlider editable label={t('fs_freq')} min={20} max={20000} step={1} unit=" Hz" value={current.frequency} onChange={frequency => modify({ frequency })} />
          {filterControls[current.type].q && <AudioSlider editable label={t('fs_q')} min={0.2} max={16} step={0.1} value={current.Q} onChange={Q => modify({ Q })} />}
          {filterControls[current.type].gain && <AudioSlider editable label={t('fs_gain')} min={-18} max={18} step={0.5} unit=" dB" value={current.gain} onChange={gain => modify({ gain })} />}
        </Group>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
          <Tool title={t('fs_remove')} disabled={fx.bands.length < 2} onPress={() => { apply({ bands: fx.bands.filter((_, i) => selected !== i) }); setBand(Math.max(0, selected - 1)) }} />
          <Tool primary title={t('fs_add')} disabled={fx.bands.length >= 12} onPress={() => { apply({ bands: [...fx.bands, newBand()], advanced: true }); setBand(fx.bands.length) }} />
        </View>
      </>}
      {tab === 3 && <>
        <Caption>{t('fs_save')}</Caption>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TextInput value={name} onChangeText={setName} maxLength={36} placeholder={t('fs_preset_name')} placeholderTextColor={c['c-350']} style={{ flex: 1, minHeight: 44, paddingHorizontal: 5, borderBottomWidth: 1, borderBottomColor: c['c-border-background'], color: c['c-font'], marginRight: 10 }} />
          <Tool primary title={t('fs_confirm')} disabled={!name.trim()} onPress={store} />
        </View>
        <Caption>{t('fs_preset')}</Caption>
        {!presets.length && <Empty title={t('fs_preset_empty')} icon="slider" />}
        {presets.map(preset => <RowItem key={preset.id} glyph="album" label={preset.name} hint={t('fs_apply_preset')} press={() => { apply(parseEffects(JSON.stringify(preset))); setBand(0); setTab(0) }}>
          <GlyphButton name="remove" label={t('fs_remove')} onPress={() => Alert.alert(t('fs_remove'), preset.name, [{ text: t('fs_cancel') }, { text: t('fs_confirm'), onPress: () => save(presets.filter(x => x.id !== preset.id)) }])} />
        </RowItem>)}
      </>}
    </ScrollView>
  </PageFrame>
}
