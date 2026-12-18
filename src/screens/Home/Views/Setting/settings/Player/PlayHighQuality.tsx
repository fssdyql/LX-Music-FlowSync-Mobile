import { memo, useMemo } from 'react'

import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { TRY_QUALITYS_LIST } from '@/core/music/utils'

const useActive = (id: LX.Quality) => {
  const q = useSettingValue('player.playQuality')
  const isActive = useMemo(() => q == id, [q, id])
  return isActive
}

const Item = ({ id, name }: {
  id: LX.Quality
  name: string
}) => {
  const isActive = useActive(id)
  // const [toggleCheckBox, setToggleCheckBox] = useState(false)
  return <CheckBox marginRight={8} check={isActive} label={name} onChange={() => { updateSetting({ 'player.playQuality': id }) }} need />
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const mfQuality = useSettingValue('player.mfQuality')
  const disabled = useSettingValue('player.disableToggleSourceOnError')
  const names: Partial<Record<LX.Quality, string>> = {
    master: t('fs_source_quality_master'),
    atmos_plus: t('fs_source_quality_atmos_plus'),
    atmos: t('fs_source_quality_atmos'),
    hires: 'Hi-Res',
    flac24bit: 'FLAC 24bit',
    flac: 'FLAC',
  }
  const playQualityList = useMemo(() => {
    return [...TRY_QUALITYS_LIST, '128k'].reverse() as LX.Quality[]
  }, [])

  return (
    <SubTitle title={t('setting_play_play_quality')}>
      <View style={styles.list}>
        {
          playQualityList.map((q) => <Item name={names[q] ?? q} id={q} key={q} />)
        }
      </View>
      <Text style={{ marginTop: 10, marginBottom: 6 }}>{t('fs_mf_quality')}</Text>
      <View style={styles.list}>
        {(['high', 'low'] as const).map(value => <CheckBox key={value} need marginRight={8} check={mfQuality === value}
          label={t(value === 'high' ? 'fs_mf_high' : 'fs_mf_low')} onChange={() => updateSetting({ 'player.mfQuality': value })} />)}
      </View>
      <Text size={13} color={theme['c-500']}>{t('fs_source_fallback')}</Text>
      <CheckBox check={disabled} label={t('fs_source_disable_toggle')} onChange={() => { updateSetting({ 'player.disableToggleSourceOnError': !disabled }) }} />
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
})


// export default memo(() => {
//   const t = useI18n()
//   const isPlayHighQuality = useSettingValue('player.isPlayHighQuality')
//   const setPlayHighQuality = (isPlayHighQuality: boolean) => {
//     updateSetting({ 'player.isPlayHighQuality': isPlayHighQuality })
//   }

//   return (
//     <View style={styles.content}>
//       <CheckBoxItem check={isPlayHighQuality} onChange={setPlayHighQuality} label={t('setting_play_quality')} />
//     </View>
//   )
// })


// const styles = createStyle({
//   content: {
//     marginTop: 5,
//   },
// })

