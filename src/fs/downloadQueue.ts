import { davInstance } from '@/core/engines/webdavAuth'
import { linkQuality, requestMusicUrl, txHdAttempts, type DownloadRequest } from '@/core/engines/resolve'
import { requestDownloadDetails } from './txDownload'
import { type FileDetails, qualityMatches } from './fileQuality'
import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native'
import { getData, saveData } from '@/plugins/storage'
import { downloadFile, temporaryDirectoryPath, stopDownload, unlink } from '@/utils/fs'
import { writeDownloadCover } from './downloadCover'
import { writeLyric } from '@/utils/localMediaMetadata'
import { getMusicUrl, getLyricInfo } from '@/core/music'
import { isExtendedDownload, isTxHd, qualityOrder } from '@/core/engines/strategy'
import { makeLyrics } from './downloadLyrics'

export interface DownloadFolder { uri: string, name: string }
export interface DownloadOptions {
  folder?: DownloadFolder
  quality: LX.Quality
  sidecar: boolean
  embed: boolean
  embedCover: boolean
  translation: boolean
  roma: boolean
  awlrc: boolean
  artistFirst: boolean
  allowFallback: boolean
}
type State = 'waiting' | 'active' | 'publishing' | 'done' | 'failed' | 'partial' | 'stopped'
export interface Task extends Partial<FileDetails> {
  tier?: LX.Quality
  uri?: string
  lyricUri?: string
  id: string
  song: LX.Music.MusicInfoOnline
  options: DownloadOptions
  state: State
  progress: number
  audio?: string
  lyric?: string
  reason?: 'fs_quality_missing' | 'fs_dl_hd_missing' | 'fs_dl_hd_mismatch' | 'fs_tag_failed' | 'fs_no_side' | 'fs_dl_permission' | 'fs_dl_bad_file' | 'fs_dl_no_lyrics' | 'fs_cover_failed'
}
const native = NativeModules.FsDocuments as {
  audioStats: (path: string) => Promise<FileDetails>
  identify: (path: string) => Promise<string>
  publishAudio: (path: string, name: string, lyrics: string | null, destination: string) => Promise<{ audio: string, lyric?: string, uri: string, lyricUri?: string }>
  chooseDownloadTree: (current: string, oem: boolean) => Promise<DownloadFolder | null>
}
const queueKey = 'fs.download.queue.1'
const optionsKey = 'fs.download.options.1'
const listeners = new Set<() => void>()
const defaults: DownloadOptions = { quality: '320k', embed: true, embedCover: false, sidecar: true, translation: true, roma: true, awlrc: true, artistFirst: true, allowFallback: false }
let options = defaults
let queue: Task[] = []
let ready: Promise<void> | undefined
let active: Task | null = null
let cancelDav: (() => void) | null = null
let job: number | null = null
let writes = Promise.resolve()
export const snapshot = () => queue.map(row => ({ ...row }))
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
function emit(persist = true) {
  for (const notify of listeners) notify()
  if (persist) {
    const items = snapshot()
    writes = writes.catch(() => {}).then(async() => { await saveData(queueKey, items) })
    void writes.catch(() => {})
  }
}
export async function initDownloads() {
  if (!ready) {
    ready = Promise.all([getData<Task[]>(queueKey), getData<DownloadOptions>(optionsKey)]).then(([list, prefs]) => {
      if (prefs && qualityOrder.includes(prefs.quality)) {
        options = { ...defaults, ...prefs, roma: prefs.roma ?? prefs.awlrc ?? defaults.roma }
      }
      queue = (Array.isArray(list) ? list : []).filter(row => row?.id && row.song?.id && row.options).map(row => {
        if (['waiting', 'publishing', 'active'].includes(row.state)) row.state = 'stopped'
        return row
      })
      emit(false)
    })
  }
  await ready
  return options
}
export const flushDownloads = async() => { await ready; await writes }
export const hasDownloads = () => !!active || queue.some(item => item.state === 'waiting')
export async function saveOptions(value: DownloadOptions) {
  await initDownloads()
  await saveData(optionsKey, value)
  options = { ...value }
  emit(false)
}
export const currentFolder = () => options.folder
export const chooseFolder = async(folder: DownloadFolder | undefined, oem: boolean) => native.chooseDownloadTree(folder?.uri ?? '', oem)
async function canWrite(folder?: DownloadFolder) {
  if (folder?.uri) return true
  if (Platform.OS !== 'android') return false
  if (Number(Platform.Version) >= 29 || Number(Platform.Version) < 23) return true
  const permission = PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE
  return await PermissionsAndroid.check(permission) || await PermissionsAndroid.request(permission) === PermissionsAndroid.RESULTS.GRANTED
}
export async function enqueueMany(songs: readonly LX.Music.MusicInfoOnline[], value: DownloadOptions, request?: DownloadRequest) {
  await saveOptions(value)
  if (!await canWrite(value.folder)) return 'fs_dl_permission' as const
  const pending = new Set(queue.filter(q => ['waiting', 'active', 'publishing'].includes(q.state)).map(q => q.song.id))
  const added: Task[] = []
  for (const song of songs) {
    if (pending.has(song.id)) continue
    pending.add(song.id)
    added.push({ id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), song, options: { ...value }, state: 'waiting', progress: 0 })
  }
  if (!added.length) return 'fs_dl_duplicate' as const
  const immediate = songs.length === 1 && !hasDownloads()
  queue.unshift(...added.reverse())
  emit()
  void drain(immediate ? request : undefined)
  return 'fs_dl_queued' as const
}

export const enqueue = async(song: LX.Music.MusicInfoOnline, value: DownloadOptions) => enqueueMany([song], value)

export function cancel(id: string) {
  const task = queue.find(q => q.id === id)
  if (!task || !['waiting', 'active'].includes(task.state)) return
  task.state = 'stopped'
  if (active === task) {
    if (cancelDav) cancelDav()
    else if (job != null) stopDownload(job)
  }
  emit()
}
async function scheduleRetry(id?: string) {
  await initDownloads()
  const folder = options.folder
  if (!await canWrite(folder)) throw new Error('fs_dl_permission')
  let count = 0
  const running = new Set(queue.filter(item => ['waiting', 'active', 'publishing'].includes(item.state)).map(item => item.song.id))
  for (const task of queue) {
    if (task === active || running.has(task.song.id)) continue
    if (id ? task.id !== id || !['failed', 'stopped'].includes(task.state) : task.state !== 'failed') continue
    task.options = { ...task.options, folder }
    task.state = 'waiting'
    task.progress = 0
    task.reason = undefined
    task.tier = undefined
    running.add(task.song.id)
    count++
  }
  if (count) { emit(); void drain() }
  return count
}
export const retryFailed = async() => scheduleRetry()
export const retry = async(id: string) => scheduleRetry(id)
export function remove(id?: string) {
  queue = queue.filter(q => q === active || ['waiting', 'active', 'publishing'].includes(q.state) || (id ? q.id !== id : !['done', 'partial'].includes(q.state)))
  emit()
}
const pathFor = (id: string) => temporaryDirectoryPath + '/fsdl-' + id + '.part'
async function transferAudio(item: Task, url: string, path: string) {
  const song = item.song
  const onProgress = ({ bytesWritten, contentLength }: { bytesWritten: number, contentLength: number }) => {
    if (active !== item || item.state !== 'active') return
    item.progress = contentLength > 0 ? Math.min(99, Math.round(bytesWritten / contentLength * 100)) : 0
    emit(false)
  }
  const davId = davInstance(song.meta?.mf, url)
  let response: { statusCode: number, bytesWritten: number }
  if (davId) {
    const subscription = DeviceEventEmitter.addListener('fsDavProgress', (event: { job: string, bytesWritten: number, contentLength: number }) => {
      if (event.job === item.id) onProgress(event)
    })
    cancelDav = () => NativeModules.UserApiModule.davCancel(davId, 'download:' + item.id)
    try {
      const bytesWritten: number = await NativeModules.UserApiModule.davDownload(davId, item.id, url)
      response = { statusCode: 200, bytesWritten }
    } finally {
      subscription.remove()
      cancelDav = null
    }
  } else {
    const request = downloadFile(url, path, {
      connectionTimeout: 20000, readTimeout: 45000, progressInterval: 350, progress: onProgress,
    })
    job = request.jobId
    response = await request.promise
  }
  job = null
  if (item.state === 'stopped') return
  if (response.statusCode < 200 || response.statusCode >= 300 || !response.bytesWritten) throw Error('Download failed')
  return native.identify(path)
}

async function drain(request: DownloadRequest = requestMusicUrl): Promise<void> {
  if (active) return
  const item = queue.slice().reverse().find(q => q.state === 'waiting')
  if (!item) return
  active = item
  item.state = 'active'
  emit()
  let path = pathFor(item.id)
  const stopped = () => item.state === 'stopped'
  const { song, options: opts } = item
  try {
    const hd = isTxHd(song, opts.quality)
    const details = hd ? requestDownloadDetails(song) : undefined
    const track = details ? await details.promise : song
    if (stopped()) return
    const attempts = hd ? txHdAttempts(track, opts.quality, () => !stopped()) : undefined
    let hdError: Task['reason'] = 'fs_dl_hd_missing'
    const tryExact = !opts.allowFallback || (!song.meta.mf && (song.source === 'tx' || isExtendedDownload(song.source, opts.quality)))
    let exact = attempts && request === requestMusicUrl
      ? await attempts.next().catch(() => null)
      : tryExact ? await request(track, opts.quality, true).catch(() => null) : null
    while (!stopped()) {
      if (attempts && !attempts.active()) throw Error('Source changed')
      if (!exact && !opts.allowFallback) {
        item.reason = hd ? hdError : 'fs_quality_missing'
        throw Error('Unavailable quality')
      }
      const url = exact?.url ?? await getMusicUrl({ musicInfo: track, quality: hd ? 'flac' : opts.quality, isRefresh: true })
      if (stopped()) return
      if (attempts && !attempts.active()) throw Error('Source changed')
      if (!/^https?:\/\//i.test(url)) throw Error('Invalid download URL')
      const tier = exact?.type ?? linkQuality(url)
      if (!opts.allowFallback && tier !== opts.quality) {
        item.reason = 'fs_quality_missing'
        throw Error('Unavailable quality')
      }
      try {
        const identified = await transferAudio(item, url, path)
        if (!identified) return
        path = identified
        const stats = await native.audioStats(path)
        if (stopped()) return
        if (attempts && !attempts.active()) throw Error('Source changed')
        // Even with fallback enabled, exhaust HD sources before requesting FLAC.
        if ((!opts.allowFallback || (hd && exact)) && !qualityMatches(opts.quality, tier, stats, song.meta.mf ? undefined : song.source)) {
          if (hd) hdError = 'fs_dl_hd_mismatch'
          else item.reason = 'fs_quality_missing'
          throw Error('Unexpected audio format')
        }
        item.tier = tier
        Object.assign(item, stats)
        break
      } catch (err) {
        if (!attempts || !exact || !attempts.active()) throw err
        job = null
        if (hdError !== 'fs_dl_hd_mismatch') hdError = 'fs_dl_bad_file'
        attempts.reject(exact)
        await unlink(path).catch(() => {})
        path = pathFor(item.id)
        item.progress = 0
        if (!attempts.active()) throw Error('Source changed')
        exact = await attempts.next().catch(() => null)
      }
    }
    if (stopped()) return
    let lyrics = ''
    let partial = false
    if (opts.sidecar || opts.embed) {
      try {
        const info = await getLyricInfo({ musicInfo: song })
        const raw = info.rawlrcInfo ?? info
        lyrics = makeLyrics({ ...raw, rlyric: raw.rlyric ?? info.rlyric }, opts.translation, opts.awlrc, opts.roma)
      } catch {}
      if (!lyrics) { partial = true; item.reason = 'fs_dl_no_lyrics' }
    }
    if (stopped()) return
    item.state = 'publishing'
    emit()
    if (lyrics && opts.embed) {
      try { await writeLyric(path, lyrics) } catch { partial = true; item.reason = 'fs_tag_failed' }
    }
    const name = (opts.artistFirst ? [song.singer, song.name] : [song.name, song.singer]).filter(Boolean).join(' - ')
    const sidecar = opts.sidecar || item.reason === 'fs_tag_failed'
    if (opts.embedCover) {
      try { await writeDownloadCover(song, path) } catch {
        partial = true
        item.reason ??= 'fs_cover_failed'
      }
    }
    const saved = await native.publishAudio(path, name, sidecar && lyrics ? lyrics : null, opts.folder?.uri ?? '')
    Object.assign(item, saved)
    if (sidecar && lyrics && !saved.lyric) { partial = true; item.reason = 'fs_no_side' }
    item.state = partial || (opts.sidecar && !saved.lyric) ? 'partial' : 'done'
    item.progress = 100
  } catch (e) {
    if (!stopped()) {
      item.state = 'failed'
      if ((e as { code?: string })?.code === 'E_TREE') item.reason = 'fs_dl_permission'
      if ((e as { code?: string })?.code === 'E_AUDIO') item.reason = 'fs_dl_bad_file'
    }
  } finally {
    job = null
    await unlink(path).catch(() => {})
    if (active === item) active = null
    emit()
    void drain()
  }
}
