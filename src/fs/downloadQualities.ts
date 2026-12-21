import { mfQualities } from '@/core/engines/mfTracks'
import { isExtendedDownload, qualityOrder } from '@/core/engines/strategy'

// Never probe fallback URLs: a playable lower tier is not proof that the requested file exists.
export async function probeDownloadQualities(
  song: LX.Music.MusicInfoOnline,
  exact: (song: LX.Music.MusicInfoOnline, quality: LX.Quality, exactOnly: true) => Promise<{ url: string, type: LX.Quality }>,
  current: () => boolean,
  report: (available: LX.Quality[]) => void,
  onLink?: (tier: LX.Quality, url: string) => void,
) {
  const mf = song.meta.mf
  const candidates = mf ? mfQualities(mf.song) : qualityOrder
  const confirmed = new Map<LX.Quality, string>()
  const available = (complete = false) => qualityOrder.filter((tier, index) => {
    const url = confirmed.get(tier)
    if (!url) return false
    // A script may silently return its default link for an unknown tier.
    if (mf != null || !isExtendedDownload(song.source, tier)) return true
    return complete && !qualityOrder.slice(index + 1).some(lower => confirmed.get(lower) === url)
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
  await Promise.all([worker(), worker(), worker()])
  if (current() && !mf && (song.source === 'tx' || song.source === 'kw')) report(available(true))
}
