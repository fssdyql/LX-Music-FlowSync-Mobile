import { useEffect, useMemo } from 'react'
import { Animated, Easing, processColor, type TextStyle } from 'react-native'
import { AnimatedText } from '@/components/common/Text'
import { getPosition } from '@/plugins/player'
import state from '@/store/player/state'
import { useTheme } from '@/store/theme/hook'
import { wordColorRange } from './lyricPhase'
import { type Word } from './words'

interface WordLineProps {
  time: number
  words: Word[]
  size: number
  style: TextStyle
}

export function WordLine({ time, words, size, style }: WordLineProps) {
  const theme = useTheme()
  const clock = useMemo(() => new Animated.Value(time), [time])
  const spans = useMemo(() => {
    const color = processColor(theme['c-350'])
    const gray = (opacity: number) => typeof color === 'number'
      ? `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${(color >>> 24) / 255 * opacity})`
      : theme['c-350']
    return words.map((word, index) => {
      const range = wordColorRange(time, word, theme.isDark, gray, theme['c-primary'])
      return <Animated.Text key={index} style={{ color: clock.interpolate(range) }}>{word.text}</Animated.Text>
    })
  }, [clock, time, words, theme])

  useEffect(() => {
    let live = true
    let pending = false
    let last = -1
    let wasPlaying = false
    let speed = 0
    const end = words.reduce((t, w) => Math.max(t, w.start + w.duration), 0)
    const sync = async() => {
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
      if (playing && end > at) Animated.timing(clock, { toValue: end, duration: (end - at) / rate, easing: Easing.linear, useNativeDriver: false, isInteraction: false }).start()
    }
    const refresh = () => {
      if (pending) return
      pending = true
      void sync().catch(() => {}).finally(() => { pending = false })
    }
    refresh()
    const timer = setInterval(refresh, 250)
    return () => { live = false; clearInterval(timer); clock.stopAnimation() }
  }, [words, clock])
  return <AnimatedText textBreakStrategy="simple" style={style} size={size} color={theme['c-primary']}>{spans}</AnimatedText>
}
