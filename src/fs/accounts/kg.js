import { httpClient, getCookieValue } from './transport'
import { toMD5 as md5 } from '@/utils/musicSdk/utils'

const httpFetch = httpClient('kg')

export default function createAccount(userCookie) {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

  const WEB_SIGN_KEY = 'NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt'



  const signWebParams = (params, dataStr = '') => {
    const str = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('')
    return md5(`${WEB_SIGN_KEY}${str}${dataStr}${WEB_SIGN_KEY}`)
  }

  const buildHeaders = (cookie) => ({
    'User-Agent': UA,
    Referer: 'https://www.kugou.com/',
    cookie,
  })

  const safeDecodeName = (val) => {
    if (!val) return ''
    if (/%u[0-9a-fA-F]{4}/.test(val)) {
      try {

        return unescape(val)
      } catch {}
    }
    try {
      return decodeURIComponent(val)
    } catch {}
    try {

      return unescape(val)
    } catch {}
    return val
  }

  const getKuGooValue = (cookie, name) => {
    const kugoo = getCookieValue(cookie, 'KuGoo')
    if (!kugoo) return null
    let decoded = kugoo
    if (!kugoo.includes('&')) {
      try {
        decoded = decodeURIComponent(kugoo)
      } catch {}
    }
    const m = new RegExp(`(?:^|&)${name}=([^&]+)`).exec(decoded)
    return m ? m[1] : null
  }

  const getUserId = (cookie) => {
    return getCookieValue(cookie, 'userid') ?? getCookieValue(cookie, 'KugooID') ?? getKuGooValue(cookie, 'KugooID')
  }

  const getToken = (cookie) => {
    return getCookieValue(cookie, 'token') ?? getCookieValue(cookie, 't') ?? getKuGooValue(cookie, 't') ?? getKuGooValue(cookie, 'token')
  }

  const getNickname = (cookie) => {
    const nick = getKuGooValue(cookie, 'NickName') ?? getCookieValue(cookie, 'UserName') ?? getKuGooValue(cookie, 'UserName')
    return safeDecodeName(nick)
  }

  const pickHash = (songInfo, type) => {

    if (Array.isArray(songInfo.types)) {
      const match = songInfo.types.find(t => t.type == type)
      if (match?.hash) return match.hash
    }
    if (songInfo._types?.[type]?.hash) return songInfo._types[type].hash
    return songInfo.hash ?? songInfo.songmid
  }

  const getUserInfo = async() => {
    const cookie = userCookie
    const userid = getUserId(cookie)
    if (!userid) throw new Error('kg: Cookie 中未找到用户ID（需包含 KugooID 或 KuGoo 字段）')
    const nickname = getNickname(cookie)
    const pic = getKuGooValue(cookie, 'Pic')
    let avatar = ''
    if (pic) {
      try {
        avatar = decodeURIComponent(pic)
      } catch {}
    }
    return { uid: userid, nickname: nickname || `酷狗用户 ${userid}`, avatar }
  }

  const getUserPlaylists = async() => {
    const cookie = userCookie
    const userid = getUserId(cookie)
    const token = getToken(cookie)
    if (!userid || !token) throw new Error('kg: Cookie 需包含 KugooID 与 t（或完整 KuGoo 字段）')

    const clienttime = Date.now()
    const dfid = getCookieValue(cookie, 'dfid') ?? getCookieValue(cookie, 'kg_dfid') ?? '-'
    const mid = getCookieValue(cookie, 'kg_mid') ?? getCookieValue(cookie, 'mid') ?? md5(String(clienttime))
    const data = {
      userid: Number(userid),
      token,
      total_ver: 979,
      type: 2,
      page: 1,
      pagesize: 100,
    }
    const dataStr = JSON.stringify(data)
    const params = {
      srcappid: 2919,
      clientver: 20000,
      clienttime,
      mid,
      uuid: mid,
      dfid,
      appid: 1014,
      token,
      userid: Number(userid),
    }
    params.signature = signWebParams(params, dataStr)
    const query = Object.keys(params).map(k => `${k}=${encodeURIComponent(params[k])}`).join('&')
    const req = httpFetch(`https://gateway.kugou.com/v7/get_all_list?${query}`, {
      method: 'post',
      headers: {
        'User-Agent': UA,
        Referer: 'https://www.kugou.com/',
        'Content-Type': 'application/json',
        'x-router': 'cloudlist.service.kugou.com',
      },
      body: dataStr,
    })
    const { body } = await req.promise
    if (body?.status !== 1) throw new Error(`kg: 获取歌单失败，Cookie 可能已失效（错误码 ${body?.error_code ?? body?.errcode ?? '未知'}${body?.error_msg ? ': ' + body.error_msg : ''}）`)
    const list = body.data?.info ?? []
    return list
      .filter(p => p.name != '默认收藏' || p.count > 0)
      .map(p => ({
        id: p.global_collection_id || String(p.listid ?? p.id ?? ''),
        name: p.name,
        count: p.count ?? 0,
        img: (p.pic ?? '').replace('{size}', '150'),
        author: p.list_create_username ?? '',
      }))
  }

  const getMusicUrl = (songInfo, type) => {
    const cookie = userCookie
    const hash = pickHash(songInfo, type)
    const clienttime = Date.now()
    const mid = getCookieValue(cookie, 'kg_mid') ?? getCookieValue(cookie, 'mid') ?? md5(String(clienttime))
    const params = {
      srcappid: 2919,
      clientver: 20000,
      clienttime,
      mid,
      uuid: mid,
      dfid: getCookieValue(cookie, 'dfid') ?? getCookieValue(cookie, 'kg_dfid') ?? '-',
      appid: 1014,
      platid: 4,
      album_id: songInfo.albumId ?? '',
      album_audio_id: songInfo.audioId ?? '',
      hash,
      userid: getUserId(cookie) ?? 0,
      token: getToken(cookie) ?? '',
    }
    params.signature = signWebParams(params)
    const query = Object.keys(params).map(k => `${k}=${encodeURIComponent(params[k])}`).join('&')
    const requestObj = httpFetch(`https://wwwapi.kugou.com/play/songinfo?${query}`, {
      headers: buildHeaders(cookie),
    })
    return {
      cancelHttp: () => { requestObj.cancelHttp() },
      promise: requestObj.promise.then(({ body }) => {
        const url = body?.data?.play_url ?? body?.data?.play_backup_url
        if (body?.status !== 1 || !url) return Promise.reject(new Error('kg account: 获取播放链接失败（可能无权限或 Cookie 失效）'))
        return { url, type }
      }),
    }
  }

  return { getUserInfo, getUserPlaylists, getMusicUrl }
}
