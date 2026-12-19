import { memo, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useUserApiList } from '@/store/userApi'
import { updateSetting } from '@/core/common'
import { parseSelection } from '@/core/engines/strategy'
import { sourceDescription, startSources, subscribeSessions } from '@/core/engines/runtime'
import { setApiSources } from '@/core/apiSource'
import SourceManager from '@/fs/SourceManager'
import { createStyle } from '@/utils/tools'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import UserApiEditModal, { type UserApiEditModalType } from './UserApiEditModal'
import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'

const engines = ['lx', 'mf', 'both'] as const
export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const list = useUserApiList()
  const ids = parseSelection(useSettingValue('common.apiSources'), useSettingValue('common.apiSource'))
  const engine = useSettingValue('player.engineMode')
  const mode = useSettingValue('common.sourcePlayMode')
  const [showMF, setShowMF] = useState(false)
  const lxDialog = useRef<UserApiEditModalType>(null)
  const [expanded, expand] = useState({ lx: false, mf: false })
  const [, render] = useState(0)
  useEffect(() => subscribeSessions(() => render(n => n + 1)), [])
  const lxStatus = (id: string) => {
    const { status, failure } = sourceDescription(id)
    if (!status) return t('fs_source_idle')
    if (status === 'loading') return t('setting_basic_source_status_initing')
    if (status === 'ready') return t('setting_basic_source_status_success')
    if (failure === 'fs_timeout') return t('fs_timeout')
    return t('setting_basic_source_status_failed')
  }
  const group = (kind: 'lx' | 'mf') => {
    const sources = list.filter(item => (item.engine || 'lx') === kind)
    const rows = expanded[kind] ? sources : sources.slice(0, 3)
    const inactive = engine !== 'both' && kind !== engine
    return <View style={styles.group}>
      <View style={styles.line}>
        <Text size={14} color={theme['c-primary']}>{t(kind === 'lx' ? 'fs_lx_title' : 'fs_mf_title')}</Text>
        {inactive && !!rows.length && <Text size={12} color={theme['c-500']}>{t('fs_inactive_engine')}</Text>}
      </View>
      {!rows.length && <Text size={13} color={theme['c-500']}>{t(kind === 'lx' ? 'fs_source_empty' : 'fs_plugin_empty')}</Text>}
      {rows.map(item => {
        const selected = ids.includes(item.id)
        const showStatus = kind === 'lx' && !inactive && selected
        return <View key={item.id} style={styles.sourceRow}>
          <View style={styles.sourceName}>
            <CheckBox check={selected} onChange={on => setApiSources(on ? [...ids, item.id] : ids.filter(id => id !== item.id))}>
              <Text numberOfLines={1} style={{ flexShrink: 1 }}>{item.name}<Text size={12} color={theme['c-500']}>  {item.version}</Text></Text>
            </CheckBox>
          </View>
          {showStatus && <Text numberOfLines={2} size={13} color={theme['c-primary-font']} style={styles.sourceStatus}>{lxStatus(item.id)}</Text>}
        </View>
      })}
      {sources.length > 3 && <View style={styles.line}><Button onPress={() => expand(prev => ({ ...prev, [kind]: !prev[kind] }))}>{t(expanded[kind] ? 'fs_fold' : 'fs_show_all')} ({sources.length})</Button></View>}
    </View>
  }
  return <>
    <SubTitle title={t('fs_mode_heading')}>
      <View style={styles.line}>{(['race', 'quality'] as const).map(v => <CheckBox key={v} marginBottom={5} check={mode === v} need label={t(v === 'race' ? 'fs_race' : 'fs_quality')} onChange={() => updateSetting({ 'common.sourcePlayMode': v })} />)}</View>
    </SubTitle>
    <SubTitle title={t('fs_source_list')}>
      {group('lx')}
      {group('mf')}
    </SubTitle>
    <SubTitle title={t('fs_manage_heading')}>
      <View style={styles.line}>
        <Button onPress={() => lxDialog.current?.show()}>{t('fs_lx_sources')}</Button>
        <Button onPress={() => setShowMF(true)}>{t('fs_mf_plugins')}</Button>
      </View>
    </SubTitle>
    <SubTitle title={t('fs_engine_title')}>
      <View style={styles.engines}>
        {engines.map((v, index) => <View key={v} style={{ flex: [0.53, 1, 1.48][index], minWidth: 0 }}>
          <CheckBox compact need check={engine === v} onChange={() => {
            if (v === engine) return
            updateSetting({ 'player.engineMode': v })
            startSources()
          }}>
            <Text size={15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{['LX', 'MusicFree', t('fs_dual')][index]}</Text>
          </CheckBox>
        </View>)}
      </View>
    </SubTitle>
    <UserApiEditModal ref={lxDialog} />
    {showMF && <SourceManager dismiss={() => setShowMF(false)} />}
  </>
})
const styles = createStyle({
  engines: { flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', marginBottom: 4 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 1 },
  sourceName: { flex: 1, minWidth: 0 },
  sourceStatus: { maxWidth: '46%', textAlign: 'right', marginLeft: 8, marginRight: 12 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6, marginBottom: 6 },
  group: { marginBottom: 0 },
})
