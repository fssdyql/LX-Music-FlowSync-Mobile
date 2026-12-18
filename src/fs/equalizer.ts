import type { FilterType } from '@/config/audioEffects'

export const filterControls: Record<FilterType, { q: boolean, gain: boolean }> = {
  peaking: { q: true, gain: true },
  lowshelf: { q: false, gain: true },
  highshelf: { q: false, gain: true },
  lowpass: { q: false, gain: false },
  highpass: { q: false, gain: false },
  bandpass: { q: true, gain: false },
  notch: { q: true, gain: false },
}

// Keep fine keyboard values independent of the larger slider increments.
export const parseEqValue = (raw: string, min: number, max: number, integer: boolean): number | null => {
  const input = raw.trim().replace(/[，,。]/g, '.').replace(/[−－]/g, '-')
  if (!/^[+-]?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(input)) return null
  const n = Number(input)
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) return null
  return n === 0 ? 0 : n
}
