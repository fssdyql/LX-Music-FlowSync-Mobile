const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createServer } = require('node:http')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, deps = {}, global = {}) {
  const code = fs.readFileSync(path.resolve(__dirname, '../src', file), 'utf8')
  const { outputText } = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  vm.runInNewContext(outputText, { exports, global, require(name) {
    if (!(name in deps)) throw Error('Unexpected dependency: ' + name)
    return deps[name]
  } })
  return exports
}
const strategy = load('core/engines/strategy.ts')
const common = load('utils/common.ts')
const tracks = load('core/engines/mfTracks.ts')
const files = load('fs/fileQuality.ts')
const qualities = load('utils/musicSdk/tx/qualities.js', { '../../index': common })
const { downloadChoices, probeDownloadQualities } = load('fs/downloadQualities.ts', {
  '@/core/engines/strategy': strategy, '@/core/engines/mfTracks': tracks,
})
const track = (id = '000to0kJ2xoqyu') => ({ id: 'tx_' + id, source: 'tx', name: 'Song', singer: 'Artist', meta: {
  songId: id, strMediaMid: 'media', qualitys: [], _qualitys: { '128k': { size: '4M' }, '320k': { size: '10M' }, flac: { size: '22M' } },
} })
const provider = (id, qualities, getUrl) => ({ id, qualities, getUrl })
function resolver(providers, mode = 'quality', state = {}) {
  return load('core/engines/resolve.ts', {
    '@/fs/accounts': { accountRevision: () => state.account, getAccountUrl: async () => state.url },
    '@/utils': { toOldMusicInfo: s => s }, '@/store/setting/state': { default: { setting: { 'common.sourcePlayMode': mode } } },
    './runtime': { sourceVersion: () => state.source, pluginProviders: () => providers }, './strategy': strategy,
  })
}

test('TX old complete standard lists still refresh HD metadata, scoped by MID', async () => {
  const song = track('003kmOWC3Z7mhq')
  const { requestDownloadDetails } = load('fs/txDownload.ts', {
    '@/utils/musicSdk/tx/qualities': qualities, './downloadSizes': { listedSize: (s, q) => s.meta._qualitys[q]?.size },
    '@/utils/musicSdk/tx/musicInfo': { requestTrackInfo: mid => ({ promise: Promise.resolve({ mid, file: { media_mid: 'fresh', size_hires: 83647232 } }) }) },
  })
  const fresh = await requestDownloadDetails(song).promise
  assert.equal(fresh.meta.strMediaMid, 'fresh')
  for (const q of ['hires', 'flac24bit']) {
    assert.equal(fresh.meta._qualitys[q].size, '79.77 MiB')
    assert.equal(song.meta._qualitys[q], undefined)
  }
  assert.equal(requestDownloadDetails(fresh), undefined)
  assert.equal(requestDownloadDetails({ ...song, meta: { ...song.meta, mf: {} } }), undefined)
})

test('TX keeps both HD choices when the source only advertises one name, including identical URLs', async () => {
  for (const [selected, available] of [['hires', 'flac24bit'], ['flac24bit', 'hires']]) {
    const song = track()
    const p = provider('one', [available], async q => {
      if (q !== available) throw Error('unsupported')
      return 'https://example.org/hd.flac'
    })
    const { requestMusicUrl } = resolver([p])
    const before = downloadChoices(song, [], p.qualities, true)
    assert.deepEqual([...before.pending].filter(strategy.isHdTier), ['hires', 'flac24bit'])
    let confirmed = []
    await probeDownloadQualities(song, requestMusicUrl, () => true, result => { confirmed = [...result] })
    assert.deepEqual(confirmed, ['hires', 'flac24bit'])
    assert.equal((await requestMusicUrl(song, selected, true)).type, selected)
    assert.deepEqual(p.qualities, [available])
    await assert.rejects(requestMusicUrl({ ...song, source: 'wy' }, selected, true))
    assert.deepEqual([...downloadChoices({ ...song, meta: { mf: {} } }, [], p.qualities, false).tiers], [])
  }
})

test('TX aliases apply to exact downloads only, without accepting a declared lower tier', async () => {
  const id = 'user_api_tx'
  const state = { list: [{ id, name: 'Test' }] }
  const setting = { 'common.apiSources': JSON.stringify([id]), 'common.sourcePlayMode': 'quality' }
  const runtime = load('core/engines/runtime.ts', {
    './mfTracks': tracks, './strategy': strategy, './webdavAuth': {}, './musicFree': {},
    'react-native-background-timer': { default: { setTimeout, clearTimeout } },
    '@/utils/nativeModules/userApi': { destroyRuntime() {}, loadScript: info => info.id },
    '@/utils/data': { getUserApiScript: async () => 'test' }, '@/store/userApi': { state, action: { setStatus() {} } },
    '@/store/setting/state': { default: { setting } },
  }, { lx: { apiInitPromise: [Promise.resolve(true), true, () => {}] }, state_event: { apiSourceUpdated() {} } })
  let type = 'hires'
  runtime.bindTransport(async () => ({ data: { type, url: 'https://example.org/file' } }), () => {})
  runtime.startSources()
  await new Promise(resolve => setImmediate(resolve))
  runtime.markReady(id, true, { sources: { tx: { type: 'music', actions: ['musicUrl'], qualitys: ['flac24bit'] } } })
  await assert.rejects(runtime.pluginProviders('tx', {})[0].getUrl('flac24bit'))
  const plugin = runtime.pluginProviders('tx', {}, true)[0]
  assert.equal(await plugin.getUrl('flac24bit'), 'https://example.org/file')
  type = 'flac'
  await assert.rejects(plugin.getUrl('flac24bit'))
})

test('TX exact routes prefer the requested name and isolate stale accounts and sessions', async () => {
  const state = { account: 1, source: 1 }
  const calls = []
  const p = provider('lx', ['hires', 'flac24bit'], async q => { calls.push(q); return 'https://example.org/' + q })
  const engine = resolver([p], 'race', state)
  const attempt = engine.txHdAttempts(track(), 'hires', () => true)
  const first = await attempt.next()
  assert.deepEqual(calls, ['hires'])
  attempt.reject(first)
  assert.equal((await attempt.next()).url, 'https://example.org/flac24bit')
  state.account++
  await assert.rejects(attempt.next())
  const second = engine.txHdAttempts(track(), 'flac24bit', () => true)
  state.source++
  await assert.rejects(second.next())
  assert.deepEqual(calls, ['hires', 'flac24bit'])
})

// Two tiny, independently encoded FLAC files (4096 samples, libFLAC 1.4.3).
const pcm16 = Buffer.from('ZkxhQwAAACIQABAAAAALAAALCsRA8AAAEAAgGXThCMESzY1lGg65/gFMhAAAKCAAAAByZWZlcmVuY2UgbGliRkxBQyAxLjQuMyAyMDIzMDYyMwAAAAD/+MkIAJUAD82BEA==', 'base64')
const pcm24 = Buffer.from('ZkxhQwAAACIQABAAAAAMAAAMF3ABcAAAEAD8+/k/tu/b00g0IvN2RXlMhAAAKCAAAAByZWZlcmVuY2UgbGliRkxBQyAxLjQuMyAyMDIzMDYyMwAAAAD/+MsMABcBh+abbEM=', 'base64')
async function fixture(t, setup, mode = 'quality') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-hd-'))
  const hits = [], saved = [], fallbacks = [], writes = []
  const server = createServer((req, res) => {
    hits.push(req.url)
    if (req.url === '/expired') res.writeHead(403).end()
    else res.end(req.url === '/hd' ? pcm24 : pcm16)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); fs.rmSync(dir, { force: true, recursive: true }) })
  const base = 'http://127.0.0.1:' + server.address().port
  const providers = setup(base)
  const engine = resolver(providers, mode)
  const queue = load('fs/downloadQueue.ts', {
    'react-native': { Platform: { OS: 'android', Version: 35 }, NativeModules: { FsDocuments: {
      async identify(file) { const dst = file.replace(/\.part$/, '.flac'); fs.renameSync(file, dst); return dst },
      async audioStats(file) {
        const data = fs.readFileSync(file)
        assert.equal(data.toString('ascii', 0, 4), 'fLaC')
        return { bytes: data.length, format: 'flac', bits: 1 + ((data.readUInt16BE(20) >> 4) & 31), sampleRate: data.readUIntBE(18, 3) >>> 4 }
      },
      async publishAudio(file) { saved.push(fs.readFileSync(file)); return { audio: 'saved.flac' } },
    } } },
    '@/plugins/storage': { getData: async () => null, saveData: async (_, value) => { writes.push(JSON.stringify(value)) } },
    '@/utils/fs': { temporaryDirectoryPath: dir, unlink: fs.promises.unlink, downloadFile: (url, file) => ({ jobId: 1, promise: fetch(url).then(async res => {
      const bytes = Buffer.from(await res.arrayBuffer())
      await fs.promises.writeFile(file, bytes, { flag: 'wx' })
      return { bytesWritten: bytes.length, statusCode: res.status }
    }) }) },
    '@/core/engines/webdavAuth': { davInstance: () => false }, '@/core/engines/resolve': engine, '@/core/engines/strategy': strategy,
    './txDownload': { requestDownloadDetails: () => undefined }, './fileQuality': files, './downloadCover': {}, './downloadLyrics': {},
    '@/utils/localMediaMetadata': {}, '@/core/music': { getMusicUrl: async ({ quality }) => {
      fallbacks.push(quality); engine.saveLink('fallback', base + '/low', 'flac'); return base + '/low'
    } },
  })
  const options = { ...await queue.initDownloads(), sidecar: false, embed: false }
  const wait = async () => {
    const until = Date.now() + 5000
    while (queue.hasDownloads() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10))
    await queue.flushDownloads()
    assert.equal(queue.hasDownloads(), false)
    assert.deepEqual(fs.readdirSync(dir), [])
    assert.ok(writes.every(v => !v.includes('http://')))
    return queue.snapshot()[0]
  }
  return { queue, engine, options, wait, hits, saved, fallbacks, providers, base }
}

for (const mode of ['race', 'quality']) test(`TX ${mode}: downloaded 16-bit and expired links are discarded before 24-bit alias succeeds`, async t => {
  const f = await fixture(t, base => [provider('low', ['hires'], async () => base + '/low'),
    provider('stale', ['hires'], async () => base + '/expired'), provider('real', ['flac24bit'], async () => base + '/hd')], mode)
  const song = track()
  const request = f.engine.createDownloadRequest()
  await request(song, 'hires', true)
  await f.queue.enqueueMany([song], { ...f.options, quality: 'hires', allowFallback: true }, request)
  const task = await f.wait()
  assert.deepEqual(f.hits, ['/low', '/expired', '/hd'])
  assert.deepEqual(f.fallbacks, [])
  assert.deepEqual(f.saved, [pcm24])
  assert.equal(task.state, 'done')
  assert.equal(task.bits, 24)
  assert.equal(task.sampleRate, 96000)
  assert.equal(task.tier, 'hires')
})

test('TX batch and retry: no endless retries for one low file, no fake HD, recover after changing sources', async t => {
  const f = await fixture(t, base => [provider('low', ['hires', 'flac24bit'], async () => base + '/low')])
  await f.queue.enqueueMany([track(), track('001iLFTh0fcAdb')], { ...f.options, quality: 'flac24bit' })
  await f.wait()
  assert.equal(f.queue.snapshot().every(v => v.state === 'failed' && v.reason === 'fs_dl_hd_mismatch' && !v.tier), true)
  assert.deepEqual(f.hits, ['/low', '/low'])
  assert.deepEqual(f.saved, [])
  f.providers.splice(0, 1, provider('real', ['hires'], async () => f.base + '/hd'))
  assert.equal(await f.queue.retryFailed(), 2)
  await f.wait()
  assert.deepEqual(f.saved, [pcm24, pcm24])
  assert.equal(f.queue.snapshot().every(v => v.state === 'done' && v.tier === 'flac24bit' && v.bits === 24), true)
})

test('TX missing HD and explicit downgrade are distinct and never relabel fallback as HD', async t => {
  const f = await fixture(t, () => [])
  await f.queue.enqueue(track(), { ...f.options, quality: 'hires' })
  assert.equal((await f.wait()).reason, 'fs_dl_hd_missing')
  assert.deepEqual(f.hits, [])
  await f.queue.enqueue(track(), { ...f.options, quality: 'hires', allowFallback: true })
  assert.equal((await f.wait()).tier, 'flac')
  assert.deepEqual(f.fallbacks, ['flac'])
  assert.deepEqual(f.saved, [pcm16])
  for (const q of ['flac24bit', 'hires']) {
    assert.equal(files.qualityMatches(q, q, { format: 'flac', bytes: 42 }, 'tx'), false)
    assert.equal(files.qualityMatches(q, q, { format: 'm4a', bits: 24, sampleRate: 96000 }, 'tx'), false)
  }
})
