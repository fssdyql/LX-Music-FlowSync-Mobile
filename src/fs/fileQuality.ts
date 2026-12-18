export interface FileDetails { bytes: number, format: string, bitrate?: number, sampleRate?: number, bits?: number }
export function qualityMatches(requested: string, resolved: string | undefined, info: FileDetails) {
  if (!resolved || requested !== resolved) return false
  const format = info.format.toLowerCase()
  const lossy = ['mp3', 'aac', 'ogg'].includes(format)
  if (requested === '320k' && info.bitrate && info.bitrate < 256) return false
  if (['flac', 'flac24bit', 'hires', 'master'].includes(requested) && lossy) return false
  if (['flac24bit', 'hires'].includes(requested) && info.bits && info.bits < 24) return false
  if (['atmos', 'atmos_plus'].includes(requested) && ['mp3', 'ogg'].includes(format)) return false
  return true
}
