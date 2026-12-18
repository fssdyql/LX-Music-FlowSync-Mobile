import { memo } from 'react'
import { View, TouchableOpacity } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT } from '@/config/constant'
import { activeFx, parseEffects } from '@/config/audioEffects'
import commonState from '@/store/common/state'
import { openLibrary } from '@/fs/LibraryRoute'

export default memo(function EffectsButton({ horizontal }: { horizontal?: boolean }) {
  const c = useTheme()
  const t = useI18n()
  const active = activeFx(parseEffects(useSettingValue('player.audioEffects')))
  const color = active ? c['c-primary-font'] : c['c-font']
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('fs_audio')} hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }} onPress={() => openLibrary('effects', undefined, commonState.componentIds.playDetail)} style={{ height: '100%', width: scaleSizeH(HEADER_HEIGHT), flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
    {[8, 16, 11, 18, 8].map((height, index) => <View key={index} style={{ width: horizontal ? 2.5 : 2, marginHorizontal: 1, borderRadius: 2, height, backgroundColor: color }} />)}
  </TouchableOpacity>
})
