import { memo } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import CheckBoxItem from '../../components/CheckBoxItem'
import { remoteLyricTip } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()
  const checked = useSettingValue('player.isShowBluetoothFullLyric')
  return <View style={{ marginTop: 5 }}>
    <CheckBoxItem check={checked} onChange={enabled => {
      updateSetting({ 'player.isShowBluetoothFullLyric': enabled })
      if (enabled) void remoteLyricTip()
    }} label={t('setting_play_show_bluetooth_full_lyric')} />
  </View>
})
