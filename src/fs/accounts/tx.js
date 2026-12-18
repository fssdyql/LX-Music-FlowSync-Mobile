import { httpClient, getCookieValue } from './transport'

const httpFetch = httpClient('tx')

export default function createAccount(userCookie) {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

  const buildHeaders = (cookie) => ({
    'User-Agent': UA,
    origin: 'https://y.qq.com',
    Referer: 'https://y.qq.com/',
    cookie,
  })

  const getUin = (cookie) => {
    const uin = getCookieValue(cookie, 'uin') ?? getCookieValue(cookie, 'wxuin') ?? ''
    return uin.replace(/\D/g, '')
  }

  const getGtk = (cookie) => {
    const skey = getCookieValue(cookie, 'p_skey') ??
      getCookieValue(cookie, 'skey') ??
      getCookieValue(cookie, 'p_lskey') ??
      getCookieValue(cookie, 'qqmusic_key') ?? ''
    let hash = 5381
    for (let i = 0; i < skey.length; i++) {
      hash += (hash << 5) + skey.charCodeAt(i)
    }
    return hash & 0x7fffffff
  }

  const getAuthst = (cookie) => {
    return getCookieValue(cookie, 'qm_keyst') ?? getCookieValue(cookie, 'qqmusic_key') ?? ''
  }

  const getLoginType = (cookie) => {
    const t = getCookieValue(cookie, 'tmeLoginType')
    if (t) return Number(t)
    return getCookieValue(cookie, 'wxuin') ? 1 : 2
  }

  const buildComm = (cookie) => {
    const uin = getUin(cookie)
    const gtk = getGtk(cookie)
    return {
      uin,
      qq: uin,
      format: 'json',
      inCharset: 'utf-8',
      outCharset: 'utf-8',
      notice: 0,
      platform: 'yqq.json',
      needNewCode: 0,
      ct: 24,
      cv: 4747474,
      authst: getAuthst(cookie),
      g_tk: gtk,
      g_tk_new_20200303: gtk,
      tmeLoginType: getLoginType(cookie),
    }
  }

  const QUALITYS = {
    '128k': { prefix: 'M500', ext: 'mp3' },
    '320k': { prefix: 'M800', ext: 'mp3' },
    flac: { prefix: 'F000', ext: 'flac' },
    flac24bit: { prefix: 'RS01', ext: 'flac' },
    hires: { prefix: 'RS01', ext: 'flac' },
    atmos: { prefix: 'Q001', ext: 'flac' },
    atmos_plus: { prefix: 'Q000', ext: 'flac' },
    master: { prefix: 'AI00', ext: 'flac' },
  }

  const musicuRequest = async(reqData, cookie = userCookie) => {
    const req = httpFetch(`https://u.y.qq.com/cgi-bin/musicu.fcg?_=${Date.now()}`, {
      method: 'post',
      headers: buildHeaders(cookie),
      body: JSON.stringify({
        comm: buildComm(cookie),
        ...reqData,
      }),
    })
    return req.promise
  }

  const getUserInfo = async() => {
    const cookie = userCookie
    const uin = getUin(cookie)
    if (!uin) throw new Error('tx: Cookie 中未找到 uin')
    try {
      const { body } = await musicuRequest({
        req_1: {
          module: 'userInfo.BaseUserInfoServer',
          method: 'get_user_baseinfo_v2',
          param: { vec_uin: [uin] },
        },
      })
      const info = body?.req_1?.data?.map_userinfo?.[uin]
      return {
        uid: uin,
        nickname: info?.nick ?? `QQ ${uin}`,
        avatar: info?.headurl ?? '',
      }
    } catch {
      return { uid: uin, nickname: `QQ ${uin}`, avatar: '' }
    }
  }

  const fcgGet = async(url, params, cookie = userCookie) => {
    const uin = getUin(cookie)
    const gtk = getGtk(cookie)
    const fullParams = {
      g_tk: gtk,
      g_tk_new_20200303: gtk,
      loginUin: uin,
      hostUin: 0,
      format: 'json',
      inCharset: 'utf8',
      outCharset: 'utf-8',
      notice: 0,
      platform: 'yqq.json',
      needNewCode: 0,
      ...params,
    }
    const query = Object.keys(fullParams).map(k => `${k}=${encodeURIComponent(fullParams[k])}`).join('&')
    const req = httpFetch(`${url}?${query}`, {
      headers: buildHeaders(cookie),
    })
    const { body } = await req.promise
    return typeof body == 'string' ? JSON.parse(body.replace(/^\w+\(|\)$/g, '')) : body
  }

  const getUserPlaylists = async() => {
    const cookie = userCookie
    const uin = getUin(cookie)
    if (!uin) throw new Error('tx: Cookie 中未找到 uin')
    const lists = []
    let hasSuccess = false

    try {
      const body = await fcgGet('https://c.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss', {
        hostuin: uin,
        hostUin: uin,
        sin: 0,
        size: 200,
      }, cookie)
      const dissList = body?.data?.disslist ?? []
      hasSuccess = body?.code === 0
      for (const item of dissList) {
        if (!item.tid) continue // 跳过"我喜欢"占位空项
        lists.push({
          id: String(item.tid),
          name: item.diss_name ?? item.title,
          count: item.song_cnt ?? item.songnum ?? 0,
          img: item.diss_cover ?? item.picurl ?? '',
          author: '',
        })
      }
    } catch {}

    try {
      const body = await fcgGet('https://c.y.qq.com/fav/fcgi-bin/fcg_get_profile_order_asset.fcg', {
        ct: 20,
        cid: 205360956,
        userid: uin,
        reqtype: 3,
        sin: 0,
        ein: 99,
      }, cookie)
      const cdlist = body?.data?.cdlist ?? []
      if (body?.code === 0) hasSuccess = true
      for (const item of cdlist) {
        const id = item.dissid ?? item.tid
        if (!id) continue
        lists.push({
          id: String(id),
          name: item.dissname ?? item.title,
          count: item.songnum ?? 0,
          img: item.logo ?? item.picurl ?? '',
          author: item.nickname ?? '',
        })
      }
    } catch {}

    if (!lists.length && !hasSuccess) throw new Error('tx: 获取歌单失败，Cookie 可能已失效')
    return lists
  }

  const getMusicUrl = (songInfo, type) => {
    const cookie = userCookie
    const uin = getUin(cookie)

    const quality = QUALITYS[type]
    if (!quality) {
      return {
        cancelHttp: () => {},
        promise: Promise.reject(new Error(`tx account: 不支持的音质 ${type}`)),
      }
    }
    const mediaMid = songInfo.strMediaMid || songInfo.songmid
    const fileName = `${quality.prefix}${mediaMid}${mediaMid}.${quality.ext}`
    const guid = String(Math.floor(Math.random() * 8999999999) + 1000000000)
    const requestObj = httpFetch(`https://u.y.qq.com/cgi-bin/musicu.fcg?_=${Date.now()}`, {
      method: 'post',
      headers: buildHeaders(cookie),
      body: JSON.stringify({
        comm: buildComm(cookie),
        req_1: {
          module: 'vkey.GetVkeyServer',
          method: 'CgiGetVkey',
          param: {
            guid,
            songmid: [songInfo.songmid],
            songtype: [0],
            filename: [fileName],
            uin,
            loginflag: 1,
            platform: '20',
          },
        },
      }),
    })
    return {
      cancelHttp: () => { requestObj.cancelHttp() },
      promise: requestObj.promise.then(({ body }) => {
        const data = body?.req_1?.data
        const purl = data?.midurlinfo?.[0]?.purl
        if (!purl) return Promise.reject(new Error('tx account: 获取播放链接失败（可能无权限或 Cookie 失效）'))
        const host = data.sip?.find(s => s.startsWith('https')) ?? data.sip?.[0] ?? 'https://ws.stream.qqmusic.qq.com/'
        return { url: host + purl, type }
      }),
    }
  }

  return { getUserInfo, getUserPlaylists, getMusicUrl }
}
