// Provider responses mix absolute URLs, scheme-relative URLs and relative Kuwo image keys.
export function imageUrl(source: string, kind: string, value: unknown): string {
  if (typeof value !== 'string') return ''
  let url = value.trim().replace(/\{size\}|%7Bsize%7D/ig, '480').replace(/^\/\//, 'https://')
  if (!url || /^(?:null|undefined|0|-|none)$/i.test(url)) return ''
  if (/^https?:\/\//i.test(url)) return url.replace(/^http:\/\/([^/]+\.(?:kugou\.com|kuwo\.cn))\//i, 'https://$1/')
  if (source !== 'kw' || !/\.(?:jpe?g|png|webp)(?:\?|$)/i.test(url) || /[:\\]|\.\./.test(url)) return ''
  url = url.replace(/^\/+/, '')
  if (url.startsWith('star/')) return 'https://img1.kuwo.cn/' + url
  const folder = kind === 'artist' ? 'starheads' : 'albumcover'
  return 'https://img1.kuwo.cn/star/' + folder + '/' + (/^\d+\//.test(url) ? url : '240/' + url)
}

export function firstImage(source: string, kind: string, ...fields: unknown[]) {
  for (const value of fields) {
    const url = imageUrl(source, kind, value)
    if (url) return url
  }
  return ''
}

// Resolve lazily for visible rows. Keep failures retryable and coalesce duplicate requests.
const cache = new Map<string, string>()
const pending = new Map<string, Promise<string>>()
export async function cachedImage(key: string, fetchImage: () => Promise<string>): Promise<string> {
  const cached = cache.get(key)
  if (cached) return cached
  const task = pending.get(key)
  if (task) return task
  const request = Promise.resolve().then(fetchImage).then(url => {
    if (url) {
      if (cache.size >= 256) cache.delete(cache.keys().next().value as string)
      cache.set(key, url)
    }
    return url
  }).catch(() => '').finally(() => { pending.delete(key) })
  pending.set(key, request)
  return request
}
