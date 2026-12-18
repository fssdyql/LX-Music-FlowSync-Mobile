export const frequencies = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const
export const filterTypes = ['peaking', 'lowshelf', 'highshelf', 'lowpass', 'highpass', 'bandpass', 'notch'] as const
export type FilterType = typeof filterTypes[number]
export interface Band {
  type: FilterType
  frequency: number
  Q: number
  gain: number
}
export type Levels = Record<`hz${typeof frequencies[number]}`, number>
export type Effects = Levels & {
  eq: boolean
  advanced: boolean
  bands: Band[]
  preamp: number
  room: number
  mainGain: number
  sendGain: number
  pan: boolean
  speed: number
  width: number
}
export type Preset = Effects & { id: string, name: string }
export const gains = (values: number[]): Levels => Object.fromEntries(frequencies.map((hz, index) => ['hz' + hz, values[index] ?? 0])) as Levels
export const newBand = (): Band => ({ type: 'peaking', frequency: 1000, Q: 1, gain: 0 })
export const defaultFx = (): Effects => ({
  ...gains([]),
  room: 0, mainGain: 1, sendGain: 0.25,
  pan: false, speed: 0.12, width: 0.5,
  eq: false, preamp: 0,
  advanced: false, bands: [newBand()],
})
export const activeFx = (fx: Effects) => fx.eq || fx.advanced || fx.pan || fx.room > 0
export const defaultAudioSettings = {
  'player.skipTailSilence': true,
  'player.fadeDuration': 1.2,
  'player.fadeEnabled': true,
  'player.tailSilenceSeconds': 1.5,
  'player.audioEffects': JSON.stringify(defaultFx()),
  'player.audioPresets': '[]',
}

// Settings only persist primitives. Normalize imported data before it reaches the UI or DSP.
const bounded = (value: unknown, min: number, max: number, fallback = 0): number =>
  typeof value == 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
const normalize = (fx: Partial<Effects> | null): Effects => {
  if (!fx || typeof fx != 'object') return defaultFx()
  const bands: Band[] = Array.isArray(fx.bands) ? fx.bands.slice(0, 12).map(b => ({
    type: filterTypes.includes(b?.type) ? b.type : 'peaking',
    frequency: bounded(b?.frequency, 20, 20000, 1000), Q: bounded(b?.Q, 0.2, 16, 1), gain: bounded(b?.gain, -18, 18),
  })) : []
  return {
    ...gains(frequencies.map(hz => bounded(fx[`hz${hz}`], -12, 12))),
    eq: !!fx.eq, advanced: !!fx.advanced, pan: !!fx.pan,
    room: Math.round(bounded(fx.room, 0, 4)), mainGain: bounded(fx.mainGain, 0, 1, 1), sendGain: bounded(fx.sendGain, 0, 1, 0.25),
    width: bounded(fx.width, 0, 1, 0.5), speed: bounded(fx.speed, 0, 1, 0.12), preamp: bounded(fx.preamp, -18, 6),
    bands: bands.length ? bands : [newBand()],
  }
}
export const parseEffects = (str: string): Effects => {
  try { return normalize(JSON.parse(str)) } catch { return defaultFx() }
}
export const parsePresets = (str: string): Preset[] => {
  try {
    const list = JSON.parse(str) as Preset[]
    return Array.isArray(list) ? list.filter(v => typeof v?.name == 'string' && typeof v.id == 'string').map(v => ({ ...normalize(v), id: v.id, name: v.name })) : []
  } catch { return [] }
}
