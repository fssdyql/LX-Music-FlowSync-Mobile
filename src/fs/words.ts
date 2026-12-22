export interface Word { start: number, duration: number, text: string }
export function parseWords(input: string) {
  const lines = new Map<number, Word[]>()
  for (const line of input.split(/\r?\n/)) {
    const time = /^\s*\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(line)
    if (!time) continue
    const ms = (Number(time[1]) * 60 + Number(time[2])) * 1000 + Number(((time[3] || '') + '000').slice(0, 3))
    const re = /<(\d+),(\d+)>((?:(?!<\d+,\d+>).)*)/g
    const words: Word[] = []
    let m
    while ((m = re.exec(line)) !== null) {
      if (m[3] && +m[1] < 3600000 && +m[2] < 3600000) words.push({ start: ms + Number(m[1]), duration: Math.max(1, Number(m[2])), text: m[3] })
    }
    if (words.length && words.length < 600) lines.set(ms, words)
  }
  return lines
}

// 逐字数据可能只有普通 LRC、标签，或与当前显示的歌词不匹配。
export function matchKaraokeLines(enabled: boolean, raw: string | null, lines: ReadonlyArray<{ time: number, text: string }>) {
  if (!enabled || !raw || !lines.length) return null
  const byText = new Map<string, Array<{ time: number, words: Word[] }>>()
  for (const [time, words] of parseWords(raw)) {
    const text = words.map(word => word.text).join('').trim()
    if (!text) continue
    const rows = byText.get(text)
    if (rows) rows.push({ time, words })
    else byText.set(text, [{ time, words }])
  }

  const matches = new Map<number, Word[]>()
  for (const [index, line] of lines.entries()) {
    const candidates = byText.get(line.text.trim())
    if (!candidates) continue
    // 保留原来的时间容差，重复歌词优先取时间最接近的一行。
    let nearest = 250
    for (const row of candidates) {
      const distance = Math.abs(line.time - row.time)
      if (distance >= nearest) continue
      matches.set(index, row.words)
      if (!distance) break
      nearest = distance
    }
  }
  return matches.size ? matches : null
}
