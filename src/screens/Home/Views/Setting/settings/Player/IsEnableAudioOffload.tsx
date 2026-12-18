import { useEffect, useState, memo } from 'react'
import { NativeModules, View } from 'react-native'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { activeFx, parseEffects } from '@/config/audioEffects'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const requested = useSettingValue('player.isEnableAudioOffload')
  const tail = useSettingValue('player.skipTailSilence')
  const effects = activeFx(parseEffects(useSettingValue('player.audioEffects')))
  const blocked = effects || tail
  const [actual, setActual] = useState('idle')
  useEffect(() => {
    let alive = true
    const read = () => {
      const module = NativeModules.TrackPlayerModule
      if (!module?.fsAudioRoute || !global.lx.playerStatus.isInitialized) return
      void module.fsAudioRoute().then((value: string) => { if (alive) setActual(value) }).catch(() => {})
    }
    read()
    const timer = setInterval(read, 1500)
    return () => { alive = false; clearInterval(timer) }
  }, [requested, blocked])
  const reason = actual === 'flac_unsupported' ? t('fs_flac_no_offload')
    : actual === 'pcm_unsupported' ? t('fs_pcm_no_offload')
      : actual === 'pcm_rejected' ? t('fs_offload_rejected')
        : actual === 'pcm_speed' ? t('fs_offload_speed')
          : actual === 'pcm_api' ? t('fs_offload_api') : t('fs_path_unavailable')
  const fallback = requested && !blocked && !['offload', 'pcm_offload', 'idle', 'switching'].includes(actual)
  const route = actual === 'pcm_offload' ? t('fs_pcm_offload') : actual === 'switching' ? t('fs_path_switching') : actual === 'idle' ? t('fs_path_idle') : actual === 'offload' ? t('fs_path_offload')
    : effects ? t('fs_path_dsp') : tail ? t('fs_path_pcm') : t('fs_path_normal')
  return <View style={{ marginTop: 5 }}>
    <CheckBoxItem disabled={blocked} check={requested && !blocked} label={t('setting_play_audio_offload')}
      helpDesc={t('setting_play_audio_offload_tip')} onChange={value => {
        if (!blocked) updateSetting({ 'player.isEnableAudioOffload': value })
      }} />
    <Text color={theme['c-font-label']} size={13} style={{ marginHorizontal: 25, marginTop: 6 }}>{t('fs_path_title')}{route}</Text>
    {fallback && <Text color={theme['c-font-label']} size={12} style={{ marginHorizontal: 25, marginTop: 4 }}>{reason}</Text>}
    {blocked && <Text color={theme['c-font-label']} size={12} style={{ marginHorizontal: 25, marginTop: 4 }}>{t('fs_path_conflict')}</Text>}
  </View>
})
