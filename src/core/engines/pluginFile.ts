export type Engine = 'lx' | 'mf'
export interface FeedItem { name: string, url: string, version: string }
export interface PluginPackage { replaceId?: string, engine: Engine, script: string, name: string, version: string, origin?: string }
const clean = (value: string) => value.replace(/^\uFEFF/, '').replace(/^#![^\r\n]+[\r\n]/, '').trim()
export function resolvePluginUrl(value: string, base?: string) {
  let url = value.trim()
  if (base && !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    const match = /^https:\/\/([^/?#]+)([^?#]*)/i.exec(base)
    if (!match || !url || url.startsWith('//')) throw Error('fs_invalid_url')
    const path = url.startsWith('/') ? url : (match[2] || '/').replace(/[^/]*$/, '') + url
    const segments: string[] = []
    for (const segment of path.split('/')) {
      if (segment === '..') segments.pop()
      else if (segment && segment !== '.') segments.push(segment)
    }
    url = 'https://' + match[1] + '/' + segments.join('/')
  }
  if (!/^https:\/\/[^\s/@?#\\]+(?:[/?#][^\s\\]*)?$/i.test(url) || url.length > 4096) throw Error('fs_invalid_url')
  return url
}
export function parseFeed(input: string, base?: string): { title: string, items: FeedItem[], rejected: number } {
  let obj
  try { obj = JSON.parse(clean(input)) } catch { throw Error('fs_feed_empty') }
  const values = Array.isArray(obj) ? obj : obj?.plugins ?? obj?.data?.plugins ?? obj?.data ?? obj?.list
  if (!Array.isArray(values)) throw Error('fs_feed_empty')
  const items: FeedItem[] = []
  const unique = new Set<string>()
  let rejected = 0
  for (const entry of values) {
    const address = typeof entry === 'string' ? entry : entry?.url || entry?.src || entry?.sourceUrl || entry?.pluginUrl
    if (typeof address !== 'string') { rejected++; continue }
    let url: string
    try { url = resolvePluginUrl(address, base) } catch { rejected++; continue }
    if (unique.has(url)) continue
    unique.add(url)
    const title = String(entry?.name || entry?.platform || url.split(/[?#]/)[0].split('/').pop() || 'MusicFree').trim()
    items.push({ url, name: title.slice(0, 80), version: String(entry?.version || '').slice(0, 32) })
  }
  if (!items.length) throw Error('fs_feed_empty')
  return { title: String(obj?.name || obj?.title || '').slice(0, 80), items, rejected }
}
export function parsePlugin(input: string, engine: Engine, origin?: string, hint?: FeedItem): PluginPackage {
  if (input.length > 4 * 1024 * 1024) throw Error('fs_too_large')
  let script = clean(input)
  const invalid = engine === 'mf' ? 'fs_bad_plugin' : 'fs_bad_lx'
  if (!script || /^<(?:!doctype|html|head|body|\?xml)/i.test(script) || script.includes('\0')) throw Error(invalid)
  if (/^[\[{]/.test(script)) {
    let raw
    try { raw = JSON.parse(script) } catch {}
    if (raw != null) {
      if (typeof raw.script !== 'string') throw Error(invalid)
      script = clean(raw.script)
    }
  }
  const mf = /\bmodule\s*(?:\.\s*exports|\[\s*['"]exports['"]\s*\])|\bexports\s*(?:\.|\[)|\bexport\s+default\b|\bgetMediaSource\b/.test(script)
  const lx = /\b(?:globalThis\.)?lx\s*(?:\.|\[)|\bEVENT_NAMES\b|@name\s+[^\n]+/i.test(script)
  if (engine === 'mf') {
    if (!mf || (!/\bgetMediaSource\b|\bplatform\b|\bsearch\b/.test(script) && /\blx\s*\.\s*(?:send|on)\b/.test(script))) throw Error(invalid)
    script = script.replace(/^(\s*)export\s+default\s+/m, '$1module.exports = ')
  } else if (!lx || (mf && !/\blx\b|\bEVENT_NAMES\b/.test(script))) throw Error(invalid)
  const header = script.match(/\/\*[\s\S]*?\*\//)?.[0] || ''
  const platform = /['"]?\bplatform['"]?\s*[:=]\s*['"]([^'"\n]{1,80})['"]/.exec(script)?.[1]
  const filename = origin?.split(/[?#]/)[0].split('/').pop()?.replace(/\.(?:c?js|mjs)$/i, '')
  const name = (header.match(/@name\s+([^\r\n*]+)/)?.[1] || platform || hint?.name || filename || (engine === 'mf' ? 'MusicFree' : 'LX')).trim().slice(0, 80)
  const version = (header.match(/@version\s+([^\s*]+)/)?.[1] || script.match(/\bversion['"]?\s*[:=]\s*['"]([^'"\n]+)['"]/)?.[1] || hint?.version || '').slice(0, 36)
  return { engine, name, version, script, origin }
}

export const isNewerMF = (current: string, next: string) => {
  const parts = (version: string) => /^v?(\d+(?:\.\d+){0,4})(?:-([0-9A-Za-z.-]+))?(?:\+[^\s]+)?$/.exec(version.trim())
  const a = parts(current), b = parts(next)
  if (!a || !b) return false
  const before = a[1].split('.').map(Number), after = b[1].split('.').map(Number)
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    if ((before[i] || 0) !== (after[i] || 0)) return (after[i] || 0) > (before[i] || 0)
  }
  return !!a[2] && !b[2]
}
