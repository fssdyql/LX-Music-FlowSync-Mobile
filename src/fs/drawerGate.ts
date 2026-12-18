// A native drawer must finish closing before the navigation stack detaches its screen.
export function drawerGate(close: () => void) {
  let pending: (() => void) | undefined
  let alive = true
  return {
    select(task: () => void) {
      if (!alive || pending) return
      pending = task
      close()
    },
    closed() {
      const task = pending
      pending = undefined
      if (alive) task?.()
    },
    dispose() { alive = false; pending = undefined },
  }
}
