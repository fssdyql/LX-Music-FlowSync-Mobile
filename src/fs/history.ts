import { AppState } from 'react-native'
import player from '@/store/player/state'
import { getData, saveData } from '@/plugins/storage'
import { combineHistory, type PlayHistoryRecord } from './historyFormat'

const key = 'playHistory.records'
let rows: PlayHistoryRecord[] = []
let active: PlayHistoryRecord | null = null
let last = 0
let initialized = false
let dirty = false
let writes = Promise.resolve()
let ready: Promise<void> | undefined
const listeners = new Set<() => void>()
export const readHistory = () => rows
export const subscribeHistory = (fn: () => void) => {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
function notify() { for (const listener of listeners) listener() }
export async function flushHistory() {
  if (dirty) {
    dirty = false
    const snapshot = rows.map(item => ({ ...item }))
    writes = writes.catch(() => {}).then(async() => { await saveData(key, snapshot) }).catch(err => { dirty = true; throw err })
  }
  await writes
}
export async function replaceHistory(incoming: PlayHistoryRecord[], merge: boolean) {
  await ready
  rows = combineHistory(merge ? rows : [], incoming)
  active = null
  dirty = true
  notify()
  await flushHistory()
}
function tick() {
  const now = Date.now()
  const item = player.playMusicInfo.musicInfo
  const song = item && 'progress' in item ? item.metadata.musicInfo : item
  if (!song || !player.isPlay) { last = 0; return }
  if (!active || active.musicId !== String(song.id)) {
    active = { recordId: String(now) + '-' + Math.random().toString(36).slice(2), musicId: String(song.id), name: song.name, singer: song.singer || '', source: String(song.source), startedAt: now, endedAt: now, durationMs: 0 }
    last = now
    return
  }
  const delta = last ? Math.min(1500, Math.max(0, now - last)) : 0
  last = now
  if (!delta) return
  active.durationMs += delta
  active.endedAt = now
  if (active.durationMs < 500) return
  if (rows[0]?.recordId !== active.recordId) rows = [active, ...rows]
  dirty = true
  notify()
}
export async function initHistory() {
  if (initialized) return ready
  initialized = true
  ready = getData<PlayHistoryRecord[]>(key).then(saved => {
    rows = saved || []
    notify()
    const save = () => { void flushHistory().catch(() => {}) }
    global.app_event.on('musicToggled', () => { active = null; last = 0; save() })
    global.app_event.on('playerPlaying', tick)
    global.app_event.on('playerWaiting', () => { last = 0; save() })
    AppState.addEventListener('change', save)
    setInterval(tick, 500)
    setInterval(save, 10000)
  })
  return ready
}
