import { updateSetting } from './common'
import { parseSelection } from './engines/strategy'
import { startSources } from './engines/runtime'
import settingState from '@/store/setting/state'

export const setApiSources = (ids: string[]) => {
  const selected = [...new Set(ids)]
  updateSetting({ 'common.apiSource': selected[0] ?? '', 'common.apiSources': JSON.stringify(selected) })
  startSources()
}

export const setApiSource = (id: string) => {
  const config = settingState.setting
  if (id === config['common.apiSource']) startSources()
  else setApiSources(id ? [id] : [])
}

export const getSelectedSources = () => parseSelection(settingState.setting['common.apiSources'], settingState.setting['common.apiSource'])
