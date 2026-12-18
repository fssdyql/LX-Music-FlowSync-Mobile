import { mfQualities } from '@/core/engines/mfTracks'
import { qualityOrder } from '@/core/engines/strategy'

// Never probe fallback URLs: a playable lower tier is not proof that the requested file exists.
export async function probeDownloadQualities(
  song: LX.Music.MusicInfoOnline,
  exact: (song: LX.Music.MusicInfoOnline, quality: LX.Quality, exactOnly: true) => Promise<{ url: string, type: LX.Quality }>,
  current: () => boolean,
  report: (available: LX.Quality[]) => void,
) {
  const mf = song.meta.mf
  const candidates = mf ? mfQualities(mf.song) : qualityOrder
  const confirmed = new Set<LX.Quality>()
  let next = 0
  const worker = async() => {
    while (current() && next < candidates.length) {
      const q = candidates[next++]
      try {
        const result = await exact(song, q, true)
        if (!current() || result.type !== q || !result.url) continue
        confirmed.add(q)
        report(qualityOrder.filter(tier => confirmed.has(tier)))
      } catch { /* An unavailable tier must not hide other successful probes. */ }
    }
  }
  await Promise.all([worker(), worker(), worker()])
}
