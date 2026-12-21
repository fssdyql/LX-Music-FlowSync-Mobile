import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import CheckBoxItem from '../../components/CheckBoxItem'
import { memo, useState } from 'react'
import { View } from 'react-native'
import { DownloadPreferences } from '@/fs/DownloadPanels'
import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'

import Section from '../../components/Section'
import IsSavePlayTime from './IsSavePlayTime'
import PlayHighQuality from './PlayHighQuality'
import IsHandleAudioFocus from './IsHandleAudioFocus'
import IsEnableAudioOffload from './IsEnableAudioOffload'
import { AudioTransitions } from './AudioTransitions'
import IsAutoCleanPlayedList from './IsAutoCleanPlayedList'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsShowBluetoothFullLyric from './IsShowBluetoothFullLyric'
import IsShowNotificationImage from './IsShowNotificationImage'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsS2T from './IsS2T'
import MaxCache from './MaxCache'
import { useI18n } from '@/lang'


export default memo(() => {
  const t = useI18n()
  const [preferences, showPreferences] = useState(false)
  const karaoke = useSettingValue('player.showKaraoke')

  return (
    <Section title={t('setting_player')}>
      <IsSavePlayTime />
      <IsAutoCleanPlayedList />
      <IsHandleAudioFocus />
      <IsEnableAudioOffload />
      <AudioTransitions />
      <IsShowBluetoothLyric />
      <IsShowBluetoothFullLyric />
      <IsShowNotificationImage />
      <View style={{ marginTop: 5 }}>
        <CheckBoxItem check={karaoke} onChange={value => updateSetting({ 'player.showKaraoke': value })} label={t('fs_karaoke')} />
      </View>
      <IsShowLyricTranslation />
      <IsShowLyricRoma />
      <IsS2T />
      <MaxCache />
      <PlayHighQuality />
      <SubTitle title={t('fs_dl_options')}>
        <View style={{ flexDirection: 'row' }}><Button onPress={() => { showPreferences(true) }}>{t('fs_dl_open_setup')}</Button></View>
      </SubTitle>
      {preferences && <DownloadPreferences onClose={() => { showPreferences(false) }} />}
    </Section>
  )
})
