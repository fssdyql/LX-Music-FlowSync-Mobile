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
let previous = ''
let cache = new Map<number, Word[]>()
export function getWords(raw: string, time: number, text: string) {
  if (raw !== previous) { cache = parseWords(raw); previous = raw }
  const direct = cache.get(time)
  if (direct) return direct
  for (const [at, words] of cache) {
    if (Math.abs(time - at) < 250 && words.map(w => w.text).join('').trim() === text.trim()) return words
  }
}
