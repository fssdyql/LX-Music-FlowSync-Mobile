// The first library screen owns the visibility entry. Nested pops must not expose Home.
export const createLibraryTracker = (enter: (id: string) => void, leave: (id: string) => void) => {
  const mounted = new Set<string>()
  let owner = ''
  return (id: string) => {
    if (!mounted.size) {
      owner = 'fs-stack:' + id
      enter(owner)
    }
    mounted.add(id)
    return () => {
      if (mounted.delete(id) && !mounted.size) {
        leave(owner)
        owner = ''
      }
    }
  }
}
