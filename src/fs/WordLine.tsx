import { useEffect, useRef } from 'react'
import { Animated, Easing, Text, type TextStyle } from 'react-native'
import { getPosition } from '@/plugins/player'
import state from '@/store/player/state'
import { useTheme } from '@/store/theme/hook'
import { getWords } from './words'

export function WordLine({ time, value, style, highlight }: { time: number, value: string, style: TextStyle, highlight: string }) {
  const theme = useTheme()
  const words = getWords(state.musicInfo.lxlrc || '', time, value)
  const clock = useRef(new Animated.Value(time)).current
  useEffect(() => {
    if (!words?.length) return
    let live = true
    let pending = false
    let last = -1
    let wasPlaying = false
    let speed = 0
    const sync = async() => {
      if (pending) return
      pending = true
      try {
        const at = (await getPosition()) * 1000
        if (!live || !Number.isFinite(at)) return
        const now = Date.now()
        const playing = state.isPlay
        const rate = state.playRate || 1
        if (playing === wasPlaying && rate === speed && Math.abs(at - (playing ? now * rate + last : last)) < 65) return
        last = playing ? at - now * rate : at
        speed = rate
        wasPlaying = playing
        clock.stopAnimation()
        clock.setValue(at)
        const end = words.reduce((t, w) => Math.max(t, w.start + w.duration), at)
        if (playing && end > at) Animated.timing(clock, { toValue: end, duration: (end - at) / rate, easing: Easing.linear, useNativeDriver: false, isInteraction: false }).start()
      } catch {} finally { pending = false }
    }
    void sync()
    const timer = setInterval(() => { void sync() }, 250)
    return () => { live = false; clearInterval(timer); clock.stopAnimation() }
  }, [words, clock])
  return <Text textBreakStrategy="simple" style={[style, { color: highlight }]}>{words?.length ? words.map((word, index) => <Animated.Text key={index} style={{ color: clock.interpolate({ inputRange: [word.start, word.start + word.duration], outputRange: [theme['c-350'], highlight], extrapolate: 'clamp' }) }}>{word.text}</Animated.Text>) : value}</Text>
}
