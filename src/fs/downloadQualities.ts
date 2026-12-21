import { mfQualities } from '@/core/engines/mfTracks'
import { isExtendedDownload, isHdTier, isTxCatalogTier, isTxHd, listedQuality, qualityOrder, supportsExtendedDownload } from '@/core/engines/strategy'

type Song = LX.Music.MusicInfoOnline
const ascending = [...qualityOrder].reverse()

// A catalogue entry is not a confirmed URL. Keep ordinary QQ files selectable
// even if a probe times out; the queue still resolves and verifies the selection.
export function downloadChoices(song: Song, confirmed: LX.Quality[], advertised: LX.Quality[], checking: boolean) {
  const canTryHd = advertised.includes('flac') || supportsExtendedDownload(advertised) ||
    confirmed.some(isHdTier) || listedQuality(song, 'flac24bit') || listedQuality(song, 'hires')
  const pending = qualityOrder.filter(tier => !confirmed.includes(tier) &&
    (isTxCatalogTier(song, tier) || (isTxHd(song, tier) && canTryHd)))
  const tiers = qualityOrder.filter(tier => confirmed.includes(tier) || pending.includes(tier))
  const unavailable = song.meta.mf || checking ? [] : qualityOrder.filter(tier =>
    isExtendedDownload(song.source, tier) && !confirmed.includes(tier) &&
    (listedQuality(song, tier) || supportsExtendedDownload(advertised)))
  return { tiers, pending, unavailable }
}

// Never probe fallback URLs: a playable lower tier is not proof that the requested file exists.
export async function probeDownloadQualities(
  song: LX.Music.MusicInfoOnline,
  exact: (song: LX.Music.MusicInfoOnline, quality: LX.Quality, exactOnly: true) => Promise<{ url: string, type: LX.Quality }>,
  current: () => boolean,
  report: (available: LX.Quality[]) => void,
  onLink?: (tier: LX.Quality, url: string) => void,
) {
  const mf = song.meta.mf
  // Start with the common files rather than spending the entire first wave on
  // premium requests. Keep probing unlisted tiers for sources with extra files.
  const candidates = mf ? mfQualities(mf.song) : song.source === 'tx' ? ascending : qualityOrder
  const confirmed = new Map<LX.Quality, string>()
  const available = (complete = false) => qualityOrder.filter((tier, index) => {
    const url = confirmed.get(tier)
    if (!url) return false
    if (mf) return true
    // A script may silently return its default link for an unknown tier.
    const extended = isExtendedDownload(song.source, tier)
    if (extended && !complete) return false
    if (!extended && song.source !== 'tx') return true
    return !qualityOrder.slice(index + 1).some(lower => {
      if (isTxHd(song, tier) && isHdTier(lower)) return false
      return confirmed.get(lower) === url
    })
  })
  let next = 0
  const worker = async() => {
    while (current() && next < candidates.length) {
      const q = candidates[next++]
      try {
        const result = await exact(song, q, true)
        if (!current() || result.type !== q || !result.url) continue
        confirmed.set(q, result.url)
        report(available())
        onLink?.(q, result.url)
      } catch { /* An unavailable tier must not hide other successful probes. */ }
    }
  }
  const concurrency = !mf && song.source === 'tx' ? 2 : 3
  await Promise.all(Array.from({ length: concurrency }, worker))
  if (current() && !mf && (song.source === 'tx' || song.source === 'kw')) report(available(true))
}
