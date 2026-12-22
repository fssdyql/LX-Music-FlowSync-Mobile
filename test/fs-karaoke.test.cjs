const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file) {
  const source = fs.readFileSync(path.resolve(__dirname, '../src', file + '.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  vm.runInNewContext(outputText, { exports })
  return exports
}

const { matchKaraokeLines } = load('fs/words')
const { lyricPhase, highlightLine, wordColorRange } = load('fs/lyricPhase')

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
