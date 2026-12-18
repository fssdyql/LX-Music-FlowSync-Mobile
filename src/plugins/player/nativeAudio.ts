import { NativeModules, Platform } from 'react-native'
import { activeFx, parseEffects } from '@/config/audioEffects'
import settingState from '@/store/setting/state'

interface NativeAudio {
  fsAudioOptions: (options: string) => void
  fsFadeBeforeStop: () => Promise<void>
}
const native = Platform.OS === 'android' ? NativeModules.TrackPlayerModule as NativeAudio : undefined
const ready = () => global.lx.playerStatus.isInitialized

export const shouldOffload = (requested: boolean) => {
  const setting = settingState.setting
  return requested && !setting['player.skipTailSilence'] && !activeFx(parseEffects(setting['player.audioEffects']))
}
export const fadeBeforeStop = async() => {
  if (native && ready()) await native.fsFadeBeforeStop()
}

export const connectAudio = () => {
  if (!native || !ready()) return
  const setting = settingState.setting
  native.fsAudioOptions(JSON.stringify({
    fade: setting['player.fadeEnabled'] ? setting['player.fadeDuration'] : 0,
    tail: setting['player.skipTailSilence'] ? setting['player.tailSilenceSeconds'] : 0,
    offload: shouldOffload(setting['player.isEnableAudioOffload']),
    effects: parseEffects(setting['player.audioEffects']),
  }))
}

let installed = false
export const installAudioEvents = () => {
  if (!native || installed) return
  installed = true
  const keys = new Set(['player.skipTailSilence', 'player.tailSilenceSeconds', 'player.fadeEnabled', 'player.fadeDuration', 'player.audioEffects', 'player.isEnableAudioOffload'])
  global.state_event.on('configUpdated', changed => {
    if (changed.some(key => keys.has(key))) connectAudio()
  })
}
