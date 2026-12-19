import { memo } from 'react'
import { View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const mode = useSettingValue('common.useSystemFileSelector')
  const label = mode === false ? 'LX' : mode === 'oem' ? 'OEM' : 'Android'
  return (
    <View style={{ marginTop: 5 }}>
      <CheckBoxItem check={mode === true} indeterminate={mode === 'oem'}
        label={t('setting_basic_use_system_file_selector') + ' · ' + label}
        helpDesc={t('setting_basic_use_system_file_selector_tip')}
        onChange={() => updateSetting({ 'common.useSystemFileSelector': mode === false ? 'oem' : mode === 'oem' ? true : false })} />
    </View>
  )
})
