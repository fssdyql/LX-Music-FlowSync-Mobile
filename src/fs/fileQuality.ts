export interface FileDetails { bytes: number, format: string, bitrate?: number, sampleRate?: number, bits?: number }
export function qualityMatches(requested: string, resolved: string | undefined, info: FileDetails, source?: LX.OnlineSource) {
  if (!resolved || requested !== resolved) return false
  const format = info.format.toLowerCase()
  const lossy = ['mp3', 'aac', 'ogg'].includes(format)
  // A script's URL or tier label is not proof of bit depth. Android reads
  // the encoded sample rate and depth directly from FLAC STREAMINFO.
  if (source === 'tx' && (requested === 'flac24bit' || requested === 'hires')) {
    return format === 'flac' && (info.bits ?? 0) >= 24 && (info.sampleRate ?? 0) >= 44100
  }
  // A QQ source with an incomplete manifest may return its default lossless
  // file even when asked for a smaller download. Don't relabel it as MP3.
  if (source === 'tx' && (requested === '128k' || requested === '320k')) {
    if (!lossy && format !== 'm4a') return false
    if (requested === '128k' && info.bitrate && (info.bitrate < 96 || info.bitrate > 192)) return false
  }
  if (requested === '320k' && info.bitrate && info.bitrate < 256) return false
  if (['flac', 'flac24bit', 'hires', 'master'].includes(requested) && lossy) return false
  if (['flac24bit', 'hires'].includes(requested) && info.bits && info.bits < 24) return false
  if (['atmos', 'atmos_plus'].includes(requested) && ['mp3', 'ogg'].includes(format)) return false
  return true
}
