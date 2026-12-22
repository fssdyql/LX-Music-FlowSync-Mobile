import { memo, useMemo } from 'react'
import { Pressable, type LayoutChangeEvent } from 'react-native'
import { AnimatedColorText } from '@/components/common/Text'
import { highlightLine, inactiveOpacity, type lyricPhase } from '@/fs/lyricPhase'
import { WordLine } from '@/fs/WordLine'
import { matchKaraokeLines } from '@/fs/words'
import { type Line } from '@/plugins/lyric'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { setSpText } from '@/utils/pixelRatio'
import { createStyle } from '@/utils/tools'

export const useKaraokeLines = (lines: Line[]) => {
  const enabled = useSettingValue('player.showKaraoke')
  const { lxlrc } = usePlayerMusicInfo()
  return useMemo(() => matchKaraokeLines(enabled, lxlrc, lines), [enabled, lxlrc, lines])
}

export interface LineProps {
  line: Line
  lineNum: number
  phase: ReturnType<typeof lyricPhase>
  karaoke: ReturnType<typeof useKaraokeLines>
  fontSizeKey: 'playDetail.vertical.style.lrcFontSize' | 'playDetail.horizontal.style.lrcFontSize'
  onLayout: (lineNum: number, height: number, width: number) => void
}

export default memo(({ line, lineNum, phase, karaoke, fontSizeKey, onLayout }: LineProps) => {
  const tapToSeek = useSettingValue('playDetail.tapToSeek')
  const theme = useTheme()
  const size = useSettingValue(fontSizeKey) / 10
  const textAlign = useSettingValue('playDetail.style.align')
  const lineHeight = setSpText(size) * 1.3
  const highlighted = highlightLine(phase, karaoke !== null)
  const words = phase === 'current' ? karaoke?.get(lineNum) : undefined
  const opacity = highlighted ? 1 : inactiveOpacity

  const handleLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    onLayout(lineNum, nativeEvent.layout.height, nativeEvent.layout.width)
  }

  // textBreakStrategy="simple" 避免部分设备截断歌词。
  return (
    <Pressable style={styles.line} onLayout={handleLayout} disabled={!tapToSeek} onPress={() => { global.app_event.setProgress(line.time / 1000) }}>
      {words ? (
        <WordLine time={line.time} words={words} size={size} style={{ textAlign, lineHeight }} />
      ) : (
        <AnimatedColorText style={{ textAlign, lineHeight }} textBreakStrategy="simple"
          color={highlighted ? theme['c-primary'] : theme['c-350']} opacity={opacity} size={size}>{line.text}</AnimatedColorText>
      )}
      {line.extendedLyrics.map((lrc, index) => (
        <AnimatedColorText key={index} style={{ ...styles.lineTranslationText, textAlign, lineHeight: lineHeight * 0.8 }}
          textBreakStrategy="simple" color={highlighted ? theme['c-primary-alpha-200'] : theme['c-300']}
          opacity={opacity} size={size * 0.8}>{lrc}</AnimatedColorText>
      ))}
    </Pressable>
  )
})

const styles = createStyle({
  line: {
    paddingTop: 10,
    paddingBottom: 10,
  },
  lineTranslationText: {
    paddingTop: 5,
  },
})
