import { httpClient, getCookieValue } from './transport'

const httpFetch = httpClient('kw')

export default function createAccount(userCookie) {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

  const getHmIuvt = (cookie) => {
    const m = /(?:^|[;\s])(Hm_Iuvt_[^=\s;]+)=([^;]+)/.exec(cookie || '')
    return m ? { name: m[1], value: m[2].trim() } : null
  }

  const generateSecret = (t, e) => {
    if (e == null || e.length <= 0) return null
    let n = ''
    for (let i = 0; i < e.length; i++) n += e.charCodeAt(i).toString()
    const o = Math.floor(n.length / 5)
    const r = parseInt(n.charAt(o) + n.charAt(2 * o) + n.charAt(3 * o) + n.charAt(4 * o) + n.charAt(5 * o))
    const c = Math.ceil(e.length / 2)
    const l = Math.pow(2, 31) - 1
    if (r < 2) return null
    let d = Math.round(1e9 * Math.random()) % 1e8
    n += d
    while (n.length > 10) n = (parseInt(n.substring(0, 10)) + parseInt(n.substring(10, n.length))).toString()
    n = (r * n + c) % l
    let h = ''
    let f = ''
    for (let i = 0; i < t.length; i++) {
      h = parseInt(t.charCodeAt(i) ^ Math.floor(n / l * 255))
      f += h < 16 ? '0' + h.toString(16) : h.toString(16)
      n = (r * n + c) % l
    }
    d = d.toString(16)
    while (d.length < 8) d = '0' + d
    return f + d
  }

  const createReqId = () => {
    let str = ''
    for (let i = 0; i < 32; i++) str += Math.floor(Math.random() * 16).toString(16)
    return str
  }

  const buildHeaders = (cookie) => {
    const headers = {
      'User-Agent': UA,
      Referer: 'https://www.kuwo.cn/',
      cookie,
    }

    const hm = getHmIuvt(cookie)
    if (hm) {
      const secret = generateSecret(hm.value, hm.name)
      if (secret) headers.Secret = secret
    }

    const token = getCookieValue(cookie, 'kw_token')
    if (token) headers.csrf = token
    return headers
  }

  const QUALITYS = {
    '128k': '128kmp3',
    '320k': '320kmp3',
    flac: '2000kflac',
    flac24bit: '4000kflac',
  }

  const decodeName = (val) => {
    if (!val) return ''
    let s = val
    for (let i = 0; i < 3; i++) {
      if (/%u[0-9a-fA-F]{4}/.test(s)) {

        s = s.replace(/%u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      } else if (/%[0-9a-fA-F]{2}/.test(s)) {
        try {
          s = decodeURIComponent(s)
        } catch {
          break
        }
      } else break
    }
    return s
  }

  const getUserInfo = async() => {
    const cookie = userCookie
    const uid = getCookieValue(cookie, 'userid') ?? getCookieValue(cookie, 'uid')
    const name = getCookieValue(cookie, 'uname3') ?? getCookieValue(cookie, 'username') ?? getCookieValue(cookie, 'nickName')
    if (!uid && !getCookieValue(cookie, 'kw_token') && !getHmIuvt(cookie)) throw new Error('kw: Cookie 无效')
    const nickname = decodeName(name)
    let avatar = ''
    const pic = getCookieValue(cookie, 'pic3') ?? getCookieValue(cookie, 'pic')
    if (pic) {
      try {
        avatar = decodeURIComponent(pic)
      } catch {}
    }
    return {
      uid: uid ?? '',
      nickname: nickname || `酷我用户 ${uid ?? ''}`,
      avatar,
    }
  }

  const getUserPlaylists = async() => {
    const cookie = userCookie
    const uid = getCookieValue(cookie, 'userid') ?? getCookieValue(cookie, 'uid')
    if (!uid) throw new Error('kw: Cookie 中未找到 userid，无法获取歌单')
    const req = httpFetch(`https://nplserver.kuwo.cn/pl.svc?op=getlistbyuid&bigid=1&uid=${uid}&encode=utf8&pn=0&rn=200`, {
      headers: {
        'User-Agent': UA,
        Referer: 'https://www.kuwo.cn/',
      },
    })
    const { body } = await req.promise
    if (body?.result !== 'ok') throw new Error(`kw: 获取歌单失败（${typeof body == 'string' ? body.slice(0, 50) : (body?.result ?? '无响应')}）`)
    const list = body.plist ?? []
    return list.map(p => ({
      id: String(p.id),
      name: p.title ?? '',
      count: p.musicnum ?? 0,
      img: p.pic ?? '',
      author: '',
    }))
  }

  const getMusicUrl = (songInfo, type) => {
    const cookie = userCookie
    const br = QUALITYS[type] ?? QUALITYS['128k']
    const format = br.includes('flac') ? 'flac' : 'mp3'
    const rid = String(songInfo.songmid).replace(/^MUSIC_/, '')
    const requestObj = httpFetch(`https://www.kuwo.cn/url?rid=${rid}&type=convert_url3&br=${br}&format=${format}&response=url&from=web&t=${Date.now()}&httpsStatus=1&plat=web_www`, {
      headers: buildHeaders(cookie),
    })
    const fallback = async() => {
      const req = httpFetch(`https://www.kuwo.cn/api/v1/www/music/playUrl?mid=${rid}&type=music&httpsStatus=1&br=${br}&reqId=${createReqId()}&plat=web_www`, {
        headers: buildHeaders(cookie),
      })
      const { body } = await req.promise
      const url = body?.data?.url
      if (body?.code !== 200 || !url) throw new Error('kw account: 获取播放链接失败（可能无权限或 Cookie 失效）')
      return { url, type }
    }
    return {
      cancelHttp: () => { requestObj.cancelHttp() },
      promise: requestObj.promise.then(({ body }) => {

        const url = body?.url ?? body?.data?.url
        if (!url) return fallback()
        return { url, type }
      }).catch(fallback),
    }
  }

  return { getUserInfo, getUserPlaylists, getMusicUrl }
}
