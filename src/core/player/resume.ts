// Snapshot writes are serialized so a slow save cannot replace a newer song or seek.
export const serialWriter = <T>(save: (item: T) => Promise<unknown>) => {
  let tail = Promise.resolve()
  return (item: T) => {
    const task = tail.then(async() => { await save(item) })
    tail = task.catch(() => {})
    return task
  }
}

export const restorePosition = ({ time, maxTime }: LX.Player.SavedPlayInfo, enabled: boolean) => {
  const duration = Number.isFinite(maxTime) && maxTime > 0 ? maxTime : 0
  const position = enabled && Number.isFinite(time) && time > 0 && (!duration || time < duration) ? time : 0
  return { time: position, maxTime: duration }
}

export function savedIndex(info: LX.Player.SavedPlayInfo, list: ReadonlyArray<{ id: string }>) {
  if (info.trackId) return list.findIndex(row => row.id === info.trackId)
  return Number.isInteger(info.index) && info.index >= 0 && info.index < list.length ? info.index : -1
}

let flush = async() => {}
export const registerProgressFlush = (callback: () => Promise<void>) => { flush = callback }
export const flushPlayProgress = async() => flush()
