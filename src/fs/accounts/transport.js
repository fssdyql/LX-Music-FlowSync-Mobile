import { NativeModules } from 'react-native'
import { Buffer } from '@craftzdog/react-native-buffer'

export const getCookieValue = (raw, name) => {
  const row = raw.split(';').map(item => item.trim()).find(item => item.startsWith(name + '='))
  return row?.slice(name.length + 1)
}

// Keep each request in its own closure. No global Cookie jar and no credentials in plugins.
export const httpClient = source => (url, { headers = {}, form, body = null } = {}) => {
  const data = form ? Object.keys(form).map(key => encodeURIComponent(key) + '=' + encodeURIComponent(form[key])).join('&') : body
  const type = form ? 'application/x-www-form-urlencoded; charset=UTF-8' : 'application/json; charset=UTF-8'
  const normalized = {}
  for (const [key, value] of Object.entries(headers)) if (value != null) normalized[key] = String(value)
  const promise = NativeModules.FSAccounts.request(source, url, normalized, data, type).then(raw => {
    const binary = source === 'mg' && url.startsWith('https://app.c.nf.migu.cn/strategy/pc/listen/v2.0?')
    if (binary) {
      const buf = Buffer.from(raw, 'base64')
      if (buf[0] === 171 && buf[1] === 205 && buf[2] === 1) return { body: buf }
      raw = buf.toString('utf8')
    }
    const text = raw.trim().replace(/^\uFEFF/, '')
    try { return { body: JSON.parse(text) } } catch { return { body: text } }
  })
  return { promise, cancelHttp() {} }
}
