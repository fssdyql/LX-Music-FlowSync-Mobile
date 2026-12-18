import { createLibraryTracker } from './libraryVisibility'
import { useLayoutEffect } from 'react'
import { COMPONENT_IDS } from '@/config/constant'
import { setComponentId, removeComponentId } from '@/core/common'
import { CatalogDetail, type Entity } from './catalog/Catalog'
import EffectsPage from './EffectsPage'
import { DownloadPreferences } from './DownloadPanels'
import type { Page } from './LibraryRoute'
import HistoryPage from './HistoryPage'
import OrderPage from './OrderPage'
import DownloadPage from './DownloadPage'
const trackLibraryPage = createLibraryTracker(id => setComponentId(COMPONENT_IDS.library, id), removeComponentId)
export default function LibraryScreen({ page, componentId, selected, catalog }: { page: Page, componentId: string, selected?: string, catalog?: Entity[] }) {
  useLayoutEffect(() => trackLibraryPage(componentId), [componentId])
  if (page === 'catalog' && catalog?.length) return <CatalogDetail initial={catalog} componentId={componentId} />
  if (page === 'effects') return <EffectsPage componentId={componentId} />
  if (page === 'options') return <DownloadPreferences componentId={componentId} />
  if (page === 'order') return <OrderPage selected={selected || ''} componentId={componentId} />
  if (page === 'history') return <HistoryPage componentId={componentId} />
  return <DownloadPage componentId={componentId} />
}
