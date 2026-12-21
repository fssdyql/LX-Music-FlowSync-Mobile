import { accountRevision, getAccountUrl } from '@/fs/accounts'
import { toOldMusicInfo } from '@/utils'
import settingState from '@/store/setting/state'
import { pluginProviders, resolveMfTrack, sourceVersion } from './runtime'
import { isExtendedDownload, isTxCatalogTier, isTxHd, qualityOrder, qualitySteps, resolveProviders, supportsExtendedDownload, validateUrl } from './strategy'

interface HdAttempt {
  active: () => boolean
  routes: Set<string>
  urls: Set<string>
}

// A route is one source and one spelling, not the URL: many links are signed
// anew on every call. Never send a URL from a previous source into a script.
async function resolveTxHd(song: LX.Music.MusicInfoOnline, quality: LX.Quality, attempt: HdAttempt) {
  const { active, routes, urls } = attempt
  const mode = settingState.setting['common.sourcePlayMode']
  const providers = pluginProviders('tx', toOldMusicInfo(song), true)
  const accept = (value: unknown) => {
    const url = validateUrl(value)
    if (!active() || urls.has(url)) throw Error('Download route unavailable')
    return url
  }
  // The host account uses a single RS01 file for both names.
  if (!routes.has('account') && active()) {
    routes.add('account')
    try {
      const url = accept(await getAccountUrl(song, quality))
      return { url, type: quality, route: 'account' }
    } catch {}
  }
  const alias = quality === 'hires' ? 'flac24bit' : 'hires'
  // Prefer the exact declared tier, then its declared equivalent. Only then
  // probe incomplete LX manifests; the file must still pass the 24-bit check.
  for (const declared of [true, false]) {
    for (const tier of [quality, alias] as LX.Quality[]) {
      if (!active()) throw Error('Source changed')
      const candidates = providers.filter(p => !routes.has(p.id + ':' + tier) &&
        (declared ? p.qualities.includes(tier) : !p.qualities.includes(tier) &&
          (supportsExtendedDownload(p.qualities) || p.qualities.includes('flac'))))
      if (!candidates.length) continue
      const sources = candidates.map(p => ({
        id: p.id + ':' + tier, qualities: [tier], getUrl: async() => accept(await p.getUrl(tier)),
      }))
      try {
        const result = await resolveProviders(sources, tier, mode, active, true)
        return { url: result.url, type: quality, route: result.providerId }
      } catch {
        for (const source of sources) routes.add(source.id)
      }
    }
  }
  throw Error('No high-resolution file')
}

export function txHdAttempts(song: LX.Music.MusicInfoOnline, quality: LX.Quality, current: () => boolean) {
  const version = sourceVersion()
  const account = accountRevision()
  const active = () => current() && version === sourceVersion() && account === accountRevision()
  const attempt: HdAttempt = { active, routes: new Set(), urls: new Set() }
  return {
    active,
    reject(link: { url: string, route?: string }) {
      if (link.route) attempt.routes.add(link.route)
      attempt.urls.add(link.url)
    },
    next: async() => resolveTxHd(song, quality, attempt),
  }
}

export const requestMusicUrl = async(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality, exactOnly = false) => {
  // A MusicFree search result can only be resolved by its originating plugin.
  if (musicInfo.meta?.mf) {
    const result = await resolveMfTrack(musicInfo.meta.mf, quality, exactOnly)
    return { url: result.url, type: result.quality }
  }
  if (exactOnly && isTxHd(musicInfo, quality)) return txHdAttempts(musicInfo, quality, () => true).next()
  const account = accountRevision()
  const active = () => account === accountRevision()
  const mode = settingState.setting['common.sourcePlayMode']
  // Resolve account URLs on the host. The plugin bridge receives only the
  // public track fields, never headers, account data or the account URL.
  const publicTrack = toOldMusicInfo(musicInfo)
  const providers = pluginProviders(musicInfo.source, publicTrack)
  const levels = qualitySteps(quality)
  const getAccount = async(q: LX.Quality) => {
    if (!active()) throw new Error('Source changed')
    const result = await getAccountUrl(musicInfo, q)
    if (!active()) throw new Error('Source changed')
    return validateUrl(result)
  }
  try {
    const url = await getAccount(quality)
    if (active()) return { url, type: quality }
  } catch {}
  if (!exactOnly && levels.length > 1) providers.unshift({ id: 'account', qualities: levels.slice(1), getUrl: getAccount })
  try {
    const result = await resolveProviders(providers, quality, mode, active, exactOnly)
    return { url: result.url, type: result.quality }
  } catch (error) {
    if (!exactOnly || !active()) throw error
    const extended = isExtendedDownload(musicInfo.source, quality)
    if (!extended && !isTxCatalogTier(musicInfo, quality)) throw error
    // Some LX manifests omit ordinary QQ tiers. Try the exact catalogue tier on
    // higher-capability providers only after all declared routes have failed.
    const higher = qualityOrder.slice(0, qualityOrder.indexOf(quality))
    const compatible = providers.filter(({ qualities }) => !qualities.includes(quality) &&
      (extended ? supportsExtendedDownload(qualities) : qualities.some(tier => higher.includes(tier))))
      .map(provider => ({ ...provider, qualities: [quality] }))
    if (!compatible.length) throw error
    const result = await resolveProviders(compatible, quality, mode, active, true)
    return { url: result.url, type: result.quality }
  }
}

// Keep signed links in memory only. The key distinguishes selection, mode,
// platform switching permissions and requested tier; never reuse an old route.
interface Link { url: string, quality: LX.Quality, expires: number }
const links = new Map<string, Link>()
const lastQuality = new Map<string, LX.Quality>()
export const linkKey = (music: LX.Music.MusicInfoOnline, quality: LX.Quality, toggle: boolean) => {
  return [sourceVersion(), accountRevision(), settingState.setting['common.sourcePlayMode'], music.source, music.id, quality, toggle].join(':')
}

export type DownloadRequest = (song: LX.Music.MusicInfoOnline, quality: LX.Quality, exact: true) => ReturnType<typeof requestMusicUrl>

// One dialog and its immediate download share a short-lived request. Queued
// tasks and retries always resolve afresh; URLs never enter the task record.
export function createDownloadRequest(): DownloadRequest {
  const pending = new Map<string, { result: ReturnType<typeof requestMusicUrl>, expires: number }>()
  return async(song, quality, exact) => {
    if (song.source !== 'tx' || song.meta.mf) return requestMusicUrl(song, quality, exact)
    const key = linkKey(song, quality, false)
    const cached = pending.get(key)
    if (cached && cached.expires > Date.now()) return cached.result
    const result = requestMusicUrl(song, quality, exact).then(link => {
      if (key !== linkKey(song, quality, false)) throw Error('Source changed')
      return link
    })
    pending.set(key, { result, expires: Date.now() + 30000 })
    try { return await result } catch (err) {
      if (pending.get(key)?.result === result) pending.delete(key)
      throw err
    }
  }
}

export const readLink = (key: string): Link | undefined => {
  const link = links.get(key)
  if (link && link.expires > Date.now()) return link
  links.delete(key)
}
export const saveLink = (key: string, url: string, quality: LX.Quality) => {
  if (links.size >= 80) links.delete(links.keys().next().value as string)
  links.set(key, { url, quality, expires: Date.now() + 180000 })
  if (lastQuality.size >= 80) lastQuality.delete(lastQuality.keys().next().value as string)
  lastQuality.set(url, quality)
}
export const linkQuality = (url: string) => lastQuality.get(url)
export const clearResolvedLinks = () => {
  links.clear()
  lastQuality.clear()
}
