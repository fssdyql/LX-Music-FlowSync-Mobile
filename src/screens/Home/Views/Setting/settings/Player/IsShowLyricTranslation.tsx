import { memo } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const checked = useSettingValue('player.isShowLyricTranslation')
  return <View style={{ marginTop: 5 }}>
    <CheckBoxItem check={checked} onChange={enabled => {
      updateSetting({ 'player.isShowLyricTranslation': enabled })
    }} label={t('setting_play_show_translation')} />
  </View>
})
