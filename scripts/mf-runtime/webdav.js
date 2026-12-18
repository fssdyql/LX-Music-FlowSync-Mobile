// Read-only MusicFree WebDAV subset. All paths are relative to the configured collection.
import { load } from 'cheerio/slim'
import { Buffer } from 'buffer'

const AuthType = Object.freeze({ Password: 'password', None: 'none' })
const mimeTypes = { mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', opus: 'audio/opus', aac: 'audio/aac', ape: 'audio/ape', aiff: 'audio/aiff', alac: 'audio/alac', wma: 'audio/x-ms-wma' }
const pathParts = (path, escaped) => String(path || '').split('/').filter(Boolean).map(piece => {
  const part = escaped ? decodeURIComponent(piece) : piece
  if (part === '.' || part === '..' || /[\\/\u0000-\u001f]/.test(part)) throw Error('WebDAV: invalid path')
  return part
})
const encodePath = parts => parts.map(encodeURIComponent).join('/')
const field = (node, name) => node.find('*').filter((_, element) => element.name?.split(':').pop()?.toLowerCase() === name)

function createClient(address, options = {}) {
  const parsed = /^(https?:\/\/[^/?#@\\\s%]+)(\/[^?#]*)?$/i.exec(String(address).trim())
  if (!parsed) throw Error('WebDAV: invalid server URL')
  const origin = parsed[1]
  const base = pathParts(parsed[2], true)
  const join = path => origin + '/' + encodePath(base.concat(pathParts(path, false)))
  const auth = options.username != null && options.authType !== AuthType.None
    ? 'Basic ' + Buffer.from(String(options.username) + ':' + String(options.password || ''), 'utf8').toString('base64') : ''
  const getHeaders = () => auth ? { Authorization: auth } : {}
  const getDirectoryContents = async path => {
    const directory = pathParts(String(path || '/').trim(), false)
    const prefix = base.concat(directory)
    const url = origin + '/' + (prefix.length ? encodePath(prefix) + '/' : '')
    const body = '<?xml version="1.0" encoding="UTF-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontenttype/><d:getcontentlength/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>'
    const xml = await new Promise((resolve, reject) => {
      globalThis.lx.request(url, { method: 'PROPFIND', headers: { ...getHeaders(), Depth: '1', Accept: 'application/xml, text/xml', 'Content-Type': 'application/xml; charset=utf-8' }, body, timeout: 10000 }, (err, res) => {
        if (err || !res || res.statusCode < 200 || res.statusCode >= 300) reject(Error('WebDAV: directory request failed' + (res ? ' HTTP ' + res.statusCode : '')))
        else resolve(res.body)
      })
    })
    if (typeof xml !== 'string' || xml.length > 8388608 || !/<(?:[\w.-]+:)?multistatus\b/i.test(xml) || /<!DOCTYPE/i.test(xml)) throw Error('WebDAV: invalid multistatus')
    const $ = load(xml, { xmlMode: true })
    const rows = []
    const seen = new Set()
    field($.root(), 'response').each((_, element) => {
      const node = $(element)
      const href = field(node, 'href').first().text().trim().split(/[?#]/)[0]
      if (!href || href.startsWith('//')) return
      const absolute = /^(https?:\/\/[^/]+)(\/.*)?$/i.exec(href)
      if (absolute && absolute[1].toLowerCase() !== origin.toLowerCase()) return
      let parts
      try {
        parts = absolute ? pathParts(absolute[2], true) : href.startsWith('/') ? pathParts(href, true) : prefix.concat(pathParts(href, true))
      } catch { return }
      if (parts.length !== prefix.length + 1 || !prefix.every((item, i) => parts[i] === item)) return
      const stats = field(node, 'propstat')
      const good = stats.filter((i, el) => {
        const status = field($(el), 'status').first().text()
        return !status || /\s2\d\d\b/.test(status)
      })
      if (stats.length && !good.length) return
      if (!stats.length && /\s[345]\d\d\b/.test(field(node, 'status').first().text())) return
      const props = good.length ? good : node
      const filename = '/' + parts.slice(base.length).join('/')
      if (seen.has(filename)) return
      seen.add(filename)
      const basename = parts[parts.length - 1]
      const type = field(props, 'collection').length || href.endsWith('/') ? 'directory' : 'file'
      let mime = field(props, 'getcontenttype').first().text().split(';')[0].trim().toLowerCase()
      if (!mime || mime === 'application/octet-stream' || mime === 'application/ogg') mime = mimeTypes[basename.split('.').pop().toLowerCase()] || mime || ''
      rows.push({ filename, basename, type, mime, size: Number(field(props, 'getcontentlength').first().text()) || 0,
        lastmod: field(props, 'getlastmodified').first().text(), etag: field(props, 'getetag').first().text() })
    })
    return rows
  }
  return { getHeaders, getDirectoryContents, getFileDownloadLink: join }
}
export const webdav = Object.freeze({ AuthType, createClient })
