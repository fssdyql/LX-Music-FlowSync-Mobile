// Only a live instance that resolved this exact MF record may authorize a media request.
// Neither the header nor the instance identifier is stored on a song or in the URL cache.
interface Owner { runtimeId: string, server: string, paths: string[][] }
type RecordRef = { pluginId: string, song: unknown }
const owners = new Map<string, Owner>()
const grants = new WeakMap<object, { owner: Owner, url: string }>()

function parts(path: string, escaped = false) {
  return path.split('/').filter(Boolean).map(segment => {
    const part = escaped ? decodeURIComponent(segment) : segment
    if (part === '.' || part === '..' || /[\\/\u0000-\u001f\u007f]/.test(part)) throw Error('WebDAV: invalid path')
    return part
  })
}
const encode = (items: string[]) => items.map(encodeURIComponent).join('/')

export function registerDav(pluginId: string, runtimeId: string, values: Record<string, string>) {
  const parsed = /^(https?:\/\/[^/?#@\\\s%]+)(\/[^?#]*)?$/i.exec((values.url || '').trim())
  if (!parsed || !values.username || !values.password) throw Error('WebDAV: check server and account')
  const base = parts(parsed[2] || '', true)
  const server = parsed[1] + '/' + (base.length ? encode(base) + '/' : '')
  const paths = (values.searchPath || '/').split(',').map(path => parts(path.trim()))
  owners.set(pluginId, { runtimeId, server, paths })
}

export function revokeDav(pluginId: string, runtimeId: string) {
  if (owners.get(pluginId)?.runtimeId === runtimeId) owners.delete(pluginId)
}

export function bindDav(track: RecordRef, runtimeId: string, url: string) {
  const owner = owners.get(track.pluginId)
  if (!owner) return
  const id = (track.song as { id?: unknown } | null)?.id
  const file = typeof id === 'string' ? parts(id) : []
  if (owner.runtimeId !== runtimeId || !file.length || url !== owner.server + encode(file) ||
      !owner.paths.some(path => file.length === path.length + 1 && path.every((part, i) => part === file[i]))) {
    throw Error('WebDAV: unexpected file')
  }
  grants.set(track, { owner, url })
}

export function davInstance(track: RecordRef | undefined, url: string) {
  if (!track) return undefined
  const grant = grants.get(track)
  const current = owners.get(track.pluginId)
  if (!grant && !current) return undefined
  if (!grant || grant.owner !== current || grant.url !== url) throw Error('WebDAV: source changed')
  return current.runtimeId
}
