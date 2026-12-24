const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, deps = {}) {
  const source = fs.readFileSync(path.resolve(__dirname, '../src', file.endsWith('.js') ? file : file + '.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  vm.runInNewContext(outputText, { exports, Buffer, require: name => deps[name] || {} })
  return exports
}

const { matchKaraokeLines } = load('fs/words')
const { lyricPhase, highlightLine, wordColorRange } = load('fs/lyricPhase')

test('QQ colon timestamps survive parsing, cached playback and lyric export with exact milliseconds', async () => {
  const { default: Lyric } = await import('lrc-file-parser')
  const tools = load('utils/lrcTools')
  const tx = load('utils/musicSdk/tx/lyric.js', {
    '../../lrcTools': tools, './qrcDecode': { decodeQrc: async text => text },
  }).default
  const { buildLyricInfo } = load('core/music/utils', {
    '@/utils/lrcTools': tools, '@/store/setting/state': { default: { setting: {} } },
  })
  const { makeLyrics } = load('fs/downloadLyrics', { buffer: require('node:buffer') })
  const { parseLyric } = load('core/music/local')
  // 003qrRA03ycUqS: include the blank line and repeated text, without a network request.
  const stamps = [
    '00:00:00', '00:17:27', '00:20:72', '00:24:53', '00:27:83', '00:31:27', '00:35:02', '00:38:48',
    '00:42:39', '00:46:06', '00:49:18', '00:52:48', '00:56:25', '01:00:28', '01:03:45', '01:06:87',
    '01:10:86', '01:14:53', '01:17:59', '01:21:16', '01:25:15', '01:28:68', '01:31:85', '01:35:26',
    '01:39:46', '01:42:80', '01:46:00', '01:49:53', '01:53:50', '01:57:14', '02:00:30', '02:03:67',
  ]
  const expected = [0, 17270, 20720, 24530, 27830, 31270, 35020, 38480, 42390, 46060, 49180, 52480, 56250,
    60280, 63450, 66870, 70860, 74530, 77590, 81160, 85150, 88680, 91850, 95260, 99460, 102800, 106000,
    109530, 113500, 117140, 120300, 123670]
  const text = stamps.map((stamp, i) => (i === 22 ? '\r\n' : '') + `[${stamp}]行${i % 4}`).join('\r\n')
  const online = await tx.parseLyric(text, '[00:01.00]intro\n[00:17.27]译', '[00:17:270]roma')
  const cached = await buildLyricInfo({ lyric: text, rawlrcInfo: { lyric: text } })
  const exported = makeLyrics(cached.rawlrcInfo, false, true)
  assert.ok(exported.includes('[00:17.270]行1'))
  const packed = '[awlrc:lrc:' + Buffer.from(text).toString('base64') + ']'
  assert.equal((await buildLyricInfo(parseLyric(packed))).lyric, cached.lyric)
  for (const lyric of [online.lyric, cached.lyric, exported, parseLyric(exported).lyric]) {
    const { lines } = new Lyric({ lyric, extendedLyrics: [online.tlyric, online.rlyric] })
    assert.deepEqual(lines.map(row => row.time), expected)
    assert.deepEqual(lines[1].extendedLyrics, ['译', 'roma'])
    assert.deepEqual(lines.map(row => row.text), stamps.map((_, i) => '行' + i % 4))
  }
})

test('only leading LRC tags are normalized, with shared precision for mixed and word-timed tracks', async () => {
  const { normalizeLyricTimes } = load('utils/lrcTools')
  const standard = { lyric: '[01:02:03.45]hour\n[00:17.27]text [01:02:03]\n[12345,678]word(12345,678)' }
  assert.equal(normalizeLyricTimes(standard), standard)
  const original = { lyric: '[offset:-50]\n  [00:01.20][00:17:27]春 [01:22:33]\n[01:31:085]秋',
    tlyric: '[00:17.27]spring', rlyric: '[00:17:27]haru', lxlyric: '[00:17:27]<0,350>春' }
  const info = normalizeLyricTimes(original)
  assert.equal(info.lyric, '[offset:-50]\n  [00:01.200][00:17.270]春 [01:22:33]\n[01:31.085]秋')
  assert.equal(info.lxlyric, '[00:17.270]<0,350>春')
  assert.equal(normalizeLyricTimes(info), info)
  const { default: Lyric } = await import('lrc-file-parser')
  const { lines } = new Lyric({ lyric: info.lyric, extendedLyrics: [info.tlyric, info.rlyric] })
  assert.deepEqual(lines.map(row => row.time), [1200, 17270, 91085])
  assert.deepEqual(lines[1].extendedLyrics, ['spring', 'haru'])
})

test('only enabled karaoke with matching word timings keeps completed lyrics highlighted', () => {
  const lines = [{ time: 500, text: '前奏' }, { time: 1200, text: '春天' }, { time: 3400, text: '春天' }]
  const raw = '[00:01.200]<0,200>春<200,300>天\n[00:03.560]<0,400>春<400,500>天'
  const highlighted = (enabled, data) => {
    const karaoke = matchKaraokeLines(enabled, data, lines)
    return lines.map((line, index) => highlightLine(lyricPhase(index, 1), karaoke !== null))
  }
  assert.deepEqual(highlighted(true, raw), [true, true, false])
  assert.deepEqual(highlighted(false, raw), [false, true, false])
  for (const data of [null, '', '  ', '[offset:0]', '[00:01.200]春天', '[00:01.200]<0,300>',
    '[00:01.200]<0,300>其他', '[00:01.200]<0,300>  ', '[00:08.200]<0,300>春天']) {
    assert.deepEqual(highlighted(true, data), [false, true, false])
  }
  const karaoke = matchKaraokeLines(true, raw, lines)
  assert.equal(karaoke.has(0), false)
  assert.equal(karaoke.get(1)[0].start, 1200)
  assert.equal(karaoke.get(2)[0].start, 3560)
  assert.equal(matchKaraokeLines(true, raw, []), null)
})

test('karaoke fades unsung words from the next-line gray without delaying early words or dimming sung text', () => {
  const range = (start, dark = true) => wordColorRange(1000, { start, duration: 180, text: '春' }, dark, String, 'primary')
  const check = (actual, times, colors) => {
    assert.deepEqual(Array.from(actual.inputRange), times)
    assert.deepEqual(Array.from(actual.outputRange), colors)
    assert.equal(actual.extrapolate, 'clamp')
  }
  check(range(1000), [1000, 1180], ['0.6', 'primary'])
  check(range(1150), [1000, 1150, 1330], ['0.6', '0.75', 'primary'])
  check(range(1300), [1000, 1300, 1480], ['0.6', '0.9', 'primary'])
  check(range(1800), [1000, 1300, 1800, 1980], ['0.6', '0.9', '0.9', 'primary'])
  check(range(1800, false), [1000, 1300, 1800, 1980], ['0.6', '1', '1', 'primary'])
  check(range(920), [920, 1100], ['0.6', 'primary'])
})

test('karaoke extends the normal active palette to all completed rows across seeks', () => {
  const highlighted = (at, karaoke) => [0, 1, 2, 3, 4, 5].filter(row => highlightLine(lyricPhase(row, at), karaoke))
  assert.deepEqual(highlighted(4, true), [0, 1, 2, 3, 4])
  assert.deepEqual(highlighted(1, true), [0, 1])
  assert.deepEqual(highlighted(4, false), [4])
  assert.deepEqual(highlighted(-1, true), [])
  assert.deepEqual(highlighted(5, true), [0, 1, 2, 3, 4, 5])
})
