// OnlineList.setList always replaces the data; its append flag only preserves selection.
export function mergeSongPage<T extends { id: string }>(previous: T[], incoming: T[], reset: boolean, total?: number) {
  const base = reset ? [] : previous
  const ids = new Set(base.map(song => song.id))
  const added = incoming.filter(song => {
    if (!song?.id || ids.has(song.id)) return false
    ids.add(song.id)
    return true
  })
  const rows = added.length ? base.concat(added) : base
  return { rows, end: added.length === 0 || (!!total && total > 0 && rows.length >= total) }
}
