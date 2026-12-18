import { createContext } from 'react'
import type { CatalogPlatform } from '@/core/engines/runtime'

export const MfCatalogContext = createContext<{
  platforms: CatalogPlatform[]
  choose: (platform: CatalogPlatform) => void
} | null>(null)
