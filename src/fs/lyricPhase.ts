import { type Word } from './words'

export const inactiveOpacity = 0.6
export const lyricPhase = (row: number, active: number) => row < active ? 'past' : row === active ? 'current' : 'future'

// Karaoke extends LX's current-line palette to all completed lines.
export const highlightLine = (phase: ReturnType<typeof lyricPhase>, karaoke: boolean) =>
  phase === 'current' || (karaoke && phase === 'past')

const lineFadeMs = 300

// 换行和逐字共用播放时钟。提前开唱的字从当时的灰度直接过渡到主题色，不推迟首字。
export function wordColorRange(lineTime: number, word: Word, isDark: boolean, gray: (opacity: number) => string, highlight: string) {
  const target = isDark ? 0.9 : 1
  const inputRange = [Math.min(lineTime, word.start)]
  const outputRange = [gray(inactiveOpacity)]
  if (word.start > lineTime + lineFadeMs) {
    inputRange.push(lineTime + lineFadeMs)
    outputRange.push(gray(target))
  }
  if (word.start > lineTime) {
    const progress = Math.min(1, (word.start - lineTime) / lineFadeMs)
    inputRange.push(word.start)
    outputRange.push(gray(inactiveOpacity + (target - inactiveOpacity) * progress))
  }
  inputRange.push(word.start + word.duration)
  outputRange.push(highlight)
  return { inputRange, outputRange, extrapolate: 'clamp' as const }
}
