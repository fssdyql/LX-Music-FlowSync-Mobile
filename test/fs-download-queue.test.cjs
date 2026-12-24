const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const ts = require('typescript')
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')
function load(file, modules = {}, host = {}) {
  const { outputText } = ts.transpileModule(read('src/' + file + '.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  vm.runInNewContext(outputText, { exports, global: host, console, require(name) {
    if (name in modules) return modules[name]
    if (name === './webdavAuth' || name === '@/core/engines/webdavAuth') return load('core/engines/webdavAuth')
    throw Error('Unexpected dependency: ' + name)
  } })
  return exports
}

function downloadFixture(prefs = { quality: '320k' }) {
  const jobs = [], canceled = [], listeners = new Set()
  const tick = () => new Promise(resolve => setImmediate(resolve))
  const task = id => queue.snapshot().find(row => row.song.id === id)
  const song = id => ({ id, name: id, source: 'wy', meta: {} })
  const transfer = (url, jobId, progress) => {
    const promise = new Promise((resolve, reject) => jobs.push({ id: url.split('/').pop(), jobId, progress, resolve, reject }))
    return { jobId, promise }
  }
  const stop = jobId => {
    canceled.push(jobId)
    jobs.find(job => job.jobId === jobId).reject(Error('Canceled'))
  }
  const queue = load('fs/downloadQueue', {
    'react-native': { Platform: { OS: 'android', Version: 35 },
      DeviceEventEmitter: { addListener: (_, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) } } },
      NativeModules: {
        UserApiModule: {
          davDownload: (_, id, url) => transfer(url, 'download:' + id).promise,
          davCancel: (_, id) => stop(id),
        },
        FsDocuments: { identify: async path => path, audioStats: async () => ({ format: 'mp3', bitrate: 320 }),
          publishAudio: async () => ({ audio: 'saved' }) },
      },
    },
    '@/plugins/storage': { getData: async key => key.includes('options') ? prefs : [],
      saveData: async (key, value) => { if (key.includes('options')) prefs = value } },
    '@/utils/fs': { temporaryDirectoryPath: '/cache', unlink: async () => {}, stopDownload: stop,
      downloadFile: (url, _, options) => transfer(url, jobs.length + 1, options.progress) },
    '@/core/engines/webdavAuth': { davInstance: mf => mf?.instance },
    '@/core/engines/resolve': { requestMusicUrl: async song => ({ url: 'https://example.org/' + song.id, type: '320k' }) },
    '@/core/engines/strategy': load('core/engines/strategy'), './fileQuality': load('fs/fileQuality'),
    '@/utils/localMediaMetadata': {}, '@/core/music': {}, './downloadCover': {}, './txDownload': {}, './downloadLyrics': {},
  })
  return { queue, jobs, canceled, listeners, song, tick, task, saved: () => prefs,
    finish: async index => { jobs[index].resolve({ statusCode: 200, bytesWritten: 100 }); await tick() } }
}

test('download limit migrates to 3, fills 12 slots in order, and drains to 1 without canceling', async () => {
  const { queue, jobs, canceled, song, tick, saved, finish } = downloadFixture()
  const opts = { ...await queue.initDownloads(), embed: false, sidecar: false }
  assert.equal(opts.maxConcurrent, 3)
  const songs = Array.from({ length: 14 }, (_, i) => song(String(i)))
  await queue.enqueueMany(songs, opts)
  await tick()
  assert.deepEqual(jobs.map(job => job.id), ['0', '1', '2'])
  assert.equal(await queue.enqueue(songs[5], opts), 'fs_dl_duplicate')
  await queue.saveOptions({ ...opts, maxConcurrent: 99 })
  await tick()
  assert.equal(saved().maxConcurrent, 12)
  assert.deepEqual(jobs.map(job => job.id), songs.slice(0, 12).map(song => song.id))
  await queue.saveOptions({ ...opts, maxConcurrent: 0 })
  assert.equal(saved().maxConcurrent, 1)
  assert.equal((await downloadFixture(saved()).queue.initDownloads()).maxConcurrent, 1)
  await Promise.all(jobs.slice(1).map((_, i) => finish(i + 1)))
  assert.deepEqual(canceled, [])
  assert.equal(jobs.length, 12)
  await finish(0)
  assert.equal(jobs.length, 13)
  await finish(12)
  assert.equal(jobs.length, 14)
  await finish(13)
  assert.equal(queue.hasDownloads(), false)
  assert.ok(queue.snapshot().every(row => row.state === 'done'))
})

test('parallel local and WebDAV transfers keep separate progress, cancellation, retry and cleanup', async () => {
  const { queue, jobs, canceled, listeners, song, tick, task, finish } = downloadFixture()
  const opts = { ...await queue.initDownloads(), embed: false, sidecar: false }
  await queue.enqueueMany([song('a'), { ...song('b'), meta: { mf: { instance: 'dav' } } }, song('c'), song('d'), song('e')], opts)
  await tick()
  jobs[0].progress({ bytesWritten: 20, contentLength: 100 })
  for (const listener of listeners) listener({ job: task('b').id, bytesWritten: 40, contentLength: 100 })
  assert.deepEqual(['a', 'b', 'c'].map(id => task(id).progress), [20, 40, 0])
  queue.cancel(task('e').id)
  queue.cancel(task('a').id)
  await tick()
  assert.deepEqual(canceled, [1])
  assert.equal(jobs[3].id, 'd')
  queue.cancel(task('b').id)
  await tick()
  assert.deepEqual(canceled, [1, 'download:' + task('b').id])
  assert.equal(listeners.size, 0)
  assert.equal(await queue.retry(task('a').id), 1)
  await tick()
  jobs[0].progress({ bytesWritten: 99, contentLength: 100 })
  assert.equal(task('a').progress, 0)
  await Promise.all([finish(2), finish(3), finish(4)])
  assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map(id => task(id).state), ['done', 'stopped', 'done', 'done', 'stopped'])
  assert.equal(queue.hasDownloads(), false)
})

test('retry failed queue snapshot: one task per song, preserve quality, skip active, stopped, partial and finished', async () => {
  const queued = ['failed','failed','stopped','partial','done','failed'].map((state, n) => ({
    state, id: String(n), options: { quality: 'flac', folder: { uri: 'old' } }, song: { id: n === 1 ? '0' : String(n) }, progress: 72,
  }))
  const initial = { quality: '320k', maxConcurrent: 1, folder: { uri: 'content://selected/tree/music', name: 'chosen' } }
  const pending = new Promise(() => {})
  const api = load('fs/downloadQueue', {
    'react-native': { NativeModules: { FsDocuments: {} }, Platform: { OS: 'android', Version: 35 } },
    '@/core/engines/resolve': { requestMusicUrl: () => pending }, './fileQuality': {}, './txDownload': {},
    '@/plugins/storage': { getData: async key => key.includes('options') ? initial : queued, saveData: async () => {} },
    '@/utils/fs': { temporaryDirectoryPath: '/cache' }, '@/utils/localMediaMetadata': {}, '@/core/music': {},
    '@/core/engines/strategy': load('core/engines/strategy'), './downloadCover': { writeDownloadCover: async () => {} },
    './downloadLyrics': {},
  })
  await api.initDownloads()
  assert.equal(await api.retryFailed(), 2)
  assert.equal(await api.retryFailed(), 0)
  const list = api.snapshot()
  assert.deepEqual(Array.from(list, item => item.state), ['waiting','failed','stopped','partial','done','active'])
  assert.equal(list[0].progress, 0)
  assert.equal(list[0].options.folder.uri, initial.folder.uri)
  assert.equal(list[0].options.quality, 'flac')
  assert.equal(list[4].options.folder.uri, 'old')
})
