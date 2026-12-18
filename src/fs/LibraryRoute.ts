import { Navigation } from 'react-native-navigation'
import common from '@/store/common/state'
import themeState from '@/store/theme/state'
import { getStatusBarStyle } from '@/navigation/utils'

export type Page = 'history' | 'downloads' | 'order' | 'options' | 'effects' | 'catalog'
export const LIBRARY = 'fs.Library'
export const openLibrary = (page: Page, selected?: string, from?: string, catalog?: import('./catalog/Catalog').Entity[]) => {
  const parent = from || common.componentIds.home
  if (!parent) return
  const theme = themeState.theme
  requestAnimationFrame(() => {
    void Navigation.push(parent, { component: {
      name: LIBRARY,
      passProps: { page, selected, catalog },
      options: {
        topBar: { visible: false, height: 0, drawBehind: false },
        statusBar: { visible: true, drawBehind: true, style: getStatusBarStyle(theme.isDark), backgroundColor: 'transparent' },
        navigationBar: { backgroundColor: theme['c-content-background'] },
        layout: { componentBackgroundColor: theme['c-content-background'] },
      },
    } }).catch(() => {})
  })
}
