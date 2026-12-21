/** Same order as the desktop quality selector, highest first. */
export const qualityOrder: LX.Quality[] = ['master', 'atmos_plus', 'atmos', 'hires', 'flac24bit', 'flac', '320k', '128k']
// Some LX scripts advertise an older quality list but forward the requested tier unchanged.
export function isExtendedDownload(source: LX.OnlineSource, quality: LX.Quality) {
  return (source === 'tx' || source === 'kw') && ['atmos', 'atmos_plus', 'master'].includes(quality)
}

export const listedQuality = (song: LX.Music.MusicInfoOnline, tier: LX.Quality) =>
  song.meta._qualitys?.[tier] != null || !!song.meta.qualitys?.some(q => q.type === tier)

// Both names are used by QQ providers for the same high-resolution format.
export const isHdTier = (tier: LX.Quality): tier is 'flac24bit' | 'hires' => tier === 'flac24bit' || tier === 'hires'
export const isTxHd = (song: LX.Music.MusicInfoOnline, tier: LX.Quality) =>
  song.source === 'tx' && !song.meta.mf && isHdTier(tier)

export const isTxCatalogTier = (song: LX.Music.MusicInfoOnline, tier: LX.Quality) =>
  song.source === 'tx' && !song.meta.mf && ['128k', '320k', 'flac', 'flac24bit', 'hires'].includes(tier) && listedQuality(song, tier)

export const supportsExtendedDownload = (qualities: readonly LX.Quality[]) =>
  qualities.some(tier => ['flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'].includes(tier))

export const qualitySteps = (requested: LX.Quality): LX.Quality[] => {
  const start = qualityOrder.indexOf(requested)
  if (start >= 0) return qualityOrder.slice(start)
  return requested === '192k' ? ['192k', '128k'] : [requested, 'flac', '320k', '128k']
}

export const parseSelection = (raw: string, legacyId: string): string[] => {
  try {
    const ids: unknown = JSON.parse(raw)
    if (Array.isArray(ids)) {
      const valid = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.startsWith('user_api_')))]
      if (valid.length) return valid
    }
  } catch {}
  return legacyId.startsWith('user_api_') ? [legacyId] : []
}

export interface Provider {
  id: string
  qualities: LX.Quality[]
  getUrl: (quality: LX.Quality) => Promise<string>
}
export interface ResolvedUrl { url: string, quality: LX.Quality, providerId: string }
export const validateUrl = (value: unknown): string => {
  if (typeof value !== 'string' || !/^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/i.test(value.trim())) throw new Error('No playable URL')
  return value.trim()
}

// Promise.any is not available on all supported Hermes versions. A single failed
// or empty URL must never beat another provider that is still resolving.
const firstSuccess = async(tasks: Array<Promise<ResolvedUrl>>): Promise<ResolvedUrl> => {
  return new Promise<ResolvedUrl>((resolve, reject) => {
    let left = tasks.length
    if (!left) reject(new Error('No compatible source'))
    for (const task of tasks) void task.then(resolve, error => { if (--left === 0) reject(error) })
  })
}

export const resolveProviders = async(providers: Provider[], requested: LX.Quality, mode: 'race' | 'quality', active: () => boolean, exactOnly = false, order?: LX.Quality[]): Promise<ResolvedUrl> => {
  const steps = exactOnly ? [requested] : order ?? qualitySteps(requested)
  let finished = false
  const attempt = async(provider: Provider, quality: LX.Quality) => {
    if (finished || !active()) throw new Error('Source changed')
    const url = validateUrl(await provider.getUrl(quality))
    if (!active()) throw new Error('Source changed')
    return { url, quality, providerId: provider.id }
  }
  try {
    if (mode === 'race') {
      // Each provider starts at its own best compatible tier. Losing branches
      // cannot initiate additional fallback requests once a winner is known.
      return await firstSuccess(providers.map(async provider => {
        let error: unknown = new Error('Unsupported quality')
        for (const q of steps) {
          if (!provider.qualities.includes(q)) continue
          if (finished || !active()) break
          try { return await attempt(provider, q) } catch (e) { error = e }
        }
        throw error
      }))
    }
    // Quality mode exhausts the current tier in user order before going lower.
    let error: unknown = new Error('No compatible source')
    for (const q of steps) {
      for (const provider of providers) {
        if (!active()) throw new Error('Source changed')
        if (!provider.qualities.includes(q)) continue
        try { return await attempt(provider, q) } catch (e) { error = e }
      }
    }
    throw error
  } finally { finished = true }
}

// Ordinary FLAC avoids unsupported spatial codecs and high sample rates. A
// second failure falls through to the most widely supported baseline tier.
export const decoderFallback = (quality: LX.Quality | undefined, attempt: number): LX.Quality | undefined => {
  if (!quality) return undefined
  return attempt > 1 || ['flac', '320k', '128k', '192k'].includes(quality) ? '128k' : 'flac'
}
