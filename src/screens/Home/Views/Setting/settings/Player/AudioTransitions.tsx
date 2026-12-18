import { memo, useState } from 'react'
import { View, StyleSheet } from 'react-native'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import Text from '@/components/common/Text'
import Slider from '@/components/common/Slider'
import EqualizerValue from '@/fs/EqualizerValue'
import CheckBoxItem from '../../components/CheckBoxItem'

export const AudioSlider = ({ label, value, min, max, step, unit = '', editable = false, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  editable?: boolean
  onChange: (value: number) => void
}) => {
  const [preview, setPreview] = useState<number | null>(null)
  const theme = useTheme()
  return (
    <View style={styles.slider}>
      <View style={styles.row}>
        <Text size={14}>{label}</Text>
        {editable && preview == null
          ? <EqualizerValue label={label} value={value} min={min} max={max} integer={step === 1} unit={unit} onChange={onChange} />
          : <Text size={14} color={theme['c-font-label']}>{Number((preview ?? value).toFixed(2))}{unit}</Text>}
      </View>
      <Slider minimumValue={min} maximumValue={max} step={step} value={value}
        onValueChange={setPreview} onSlidingComplete={next => {
          setPreview(null)
          onChange(Number(next.toFixed(2)))
        }} />
    </View>
  )
}

export const AudioTransitions = memo(() => {
  const t = useI18n()
  const fade = useSettingValue('player.fadeEnabled')
  const skip = useSettingValue('player.skipTailSilence')
  const fadeDuration = useSettingValue('player.fadeDuration')
  const silence = useSettingValue('player.tailSilenceSeconds')

  return (
    <View style={styles.item}>
      <CheckBoxItem check={fade} onChange={value => { updateSetting({ 'player.fadeEnabled': value }) }} label={t('fs_fade')} />
      {fade && <AudioSlider label={t('fs_fade_duration')} min={0.2} max={5} value={fadeDuration} step={0.1} unit=" s"
        onChange={value => { updateSetting({ 'player.fadeDuration': value }) }} />}
      <CheckBoxItem check={skip} onChange={value => { updateSetting({ 'player.skipTailSilence': value }) }} label={t('fs_tail')} helpDesc={t('fs_tail_hint')} />
      {skip && <AudioSlider label={t('fs_tail_duration')} min={0.5} max={5} value={silence} step={0.1} unit=" s"
        onChange={value => { updateSetting({ 'player.tailSilenceSeconds': value }) }} />}
      </View>
  )
})
const styles = StyleSheet.create({
  item: { marginTop: 5 },
  slider: { marginHorizontal: 25, marginTop: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
})
