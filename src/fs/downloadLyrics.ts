import { Buffer } from 'buffer'

interface Lyrics { lyric: string, tlyric?: string | null, rlyric?: string | null, lxlyric?: string | null }
const stripTag = (s: string) => s.replace(/(?:^|\n)\s*\[awlrc:[^\]]+\]/gi, '').trim()
const stamp = /^\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/
const time = (s: string) => {
  const m = stamp.exec(s)
  return m ? (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number(((m[3] ?? '') + '000').slice(0, 3)) : -1
}
export function makeLyrics(data: Lyrics, translation: boolean, enhanced: boolean, roma = enhanced) {
  const plain = stripTag(data.lyric ?? '')
  const tr = translation ? stripTag(data.tlyric ?? '') : ''
  const romanized = roma ? stripTag(data.rlyric ?? '') : ''
  const lines = plain ? plain.split(/\r?\n/) : []
  if (tr || romanized) {
    for (const extra of [tr, romanized]) {
      for (const line of extra.split(/\r?\n/)) {
        if (time(line) >= 0 && line.replace(stamp, '').trim()) lines.push(line)
      }
    }
    lines.sort((a, b) => time(a) - time(b))
  }
  if (enhanced) {
    const tags: string[] = []
    for (const [key, value] of [['lrc', plain], ['tlrc', tr], ['rlrc', romanized], ['awlrc', data.lxlyric ?? '']]) {
      if (value.trim()) tags.push(key + ':' + Buffer.from(value.trim(), 'utf8').toString('base64'))
    }
    if (tags.length) lines.push('', '[awlrc:' + tags.join(',') + ']')
  }
  return lines.length ? lines.join('\n').trim() + '\n' : ''
}
