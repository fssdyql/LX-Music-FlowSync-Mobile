import { httpClient, getCookieValue } from './transport'
import { Buffer } from '@craftzdog/react-native-buffer'

const httpFetch = httpClient('mg')

export default function createAccount(userCookie) {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

  const QUALITYS = {
    '128k': 'PQ',
    '320k': 'HQ',
    flac: 'SQ',
    flac24bit: 'ZQ',
  }

  const getPacmToken = (cookie) => getCookieValue(cookie, 'pacmtoken')

  const buildAppHeaders = (cookie) => ({
    'User-Agent': UA,
    Referer: 'https://music.migu.cn/',
    channel: '014X031',
    cookie: `pacmtoken=${getPacmToken(cookie) ?? ''}`,
  })

  const buildV3Headers = (cookie) => ({
    'User-Agent': UA,
    Referer: 'https://music.migu.cn/v3',
    Origin: 'https://music.migu.cn',
    cookie,
  })

  const isBodyOk = (body) => {
    if (!body) return false
    if (body.code != null) return String(body.code) === '000000'
    if (body.returnCode != null) return String(body.returnCode) === '000000'
    return body.success === true
  }

  const getUserInfo = async() => {
    const cookie = userCookie
    const pacmtoken = getPacmToken(cookie)
    if (pacmtoken) {
      const req = httpFetch('https://app.c.nf.migu.cn/pc/user/h5/queryUserInfo/v1.0', {
        headers: buildAppHeaders(cookie),
      })
      const { body } = await req.promise
      if (!isBodyOk(body)) throw new Error(`mg: 获取用户信息失败，pacmtoken 可能已失效（${body?.code ?? body?.returnCode ?? '无响应'}）`)
      const d = body.data ?? body.userInfo ?? {}
      const nickname = d.nickName ?? d.nickname ?? d.userName ?? d.mobile ?? ''
      return {
        uid: String(d.userId ?? d.uid ?? ''),
        nickname: nickname || '咪咕用户',
        avatar: d.avatar ?? d.icon ?? d.headPic ?? '',
      }
    }

    const uid = getCookieValue(cookie, 'USER_ID')
    const sid = getCookieValue(cookie, 'migu_music_sid')
    if (!uid && !sid) throw new Error('mg: Cookie 无效（新版官网需包含 pacmtoken 字段）')
    return { uid: uid ?? '', nickname: `咪咕用户 ${uid ?? ''}`, avatar: '' }
  }

  const getUserPlaylists = async() => {
    const cookie = userCookie
    const pacmtoken = getPacmToken(cookie)
    if (!pacmtoken) throw new Error('mg: Cookie 中未找到 pacmtoken，请重新登录 music.migu.cn 后完整复制 Cookie')
    const req = httpFetch('https://app.c.nf.migu.cn/user/h5/my-music-list/v1.0?queryType=0&pageNo=1&pageSize=100', {
      headers: buildAppHeaders(cookie),
    })
    const { body } = await req.promise
    if (!isBodyOk(body)) throw new Error(`mg: 获取歌单失败，pacmtoken 可能已失效（${body?.code ?? body?.returnCode ?? '无响应'}${body?.info ? ': ' + body.info : ''}）`)
    const d = body.data ?? {}
    const list = d.list ?? d.items ?? d.playLists ?? d.myMusicList ?? []
    return list.map(p => ({
      id: String(p.playListId ?? p.musicListId ?? p.playlistId ?? p.id ?? ''),
      name: p.playListName ?? p.musicListName ?? p.listName ?? p.name ?? '',
      count: p.contentCount ?? p.musicNum ?? p.songNum ?? p.total ?? 0,
      img: p.image ?? p.imgUrl ?? p.picUrl ?? p.smallPic ?? '',
      author: '',
    })).filter(p => p.id)
  }

  const LISTEN_SECRET = 'Jk8qzuePiJ1qE3mDYhLQ3T73DtDoAhLP'

  const decryptListenData = (body) => {

    if (body && typeof body === 'object' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) return body
    let bytes = null
    if (Buffer.isBuffer(body) || body instanceof Uint8Array) bytes = new Uint8Array(body)
    else if (typeof body === 'string') {
      try {
        return JSON.parse(body)
      } catch {
        bytes = new Uint8Array(Buffer.from(body, 'binary'))
      }
    }
    if (!bytes || bytes.length < 4) return null
    if (bytes[0] !== 171 || bytes[1] !== 205 || bytes[2] !== 1) return null
    const r = bytes[3]
    const out = new Uint8Array(bytes.length - 4)
    for (let c = 4, s = 0; c < bytes.length; c++, s++) {
      out[s] = bytes[c] + r - LISTEN_SECRET.charCodeAt(s % LISTEN_SECRET.length)
    }
    try {
      return JSON.parse(Buffer.from(out).toString('utf8'))
    } catch {
      return null
    }
  }

  const getMusicUrl = (songInfo, type) => {
    const cookie = userCookie
    const toneFlag = QUALITYS[type] ?? 'PQ'
    const contentId = songInfo.songId ?? songInfo.songmid
    const copyrightId = songInfo.copyrightId ?? songInfo.songmid
    const requestObj = httpFetch(`https://app.c.nf.migu.cn/strategy/pc/listen/v2.0?contentId=${contentId}&copyrightId=${copyrightId}&scene=&netType=01&resourceType=2&toneFlag=${toneFlag}`, {
      headers: {
        'User-Agent': UA,
        Referer: 'https://music.migu.cn/',
        channel: '014X031',
        subchannel: '014X031',
        appId: 'h5',
        platform: 'H5',
        ua: 'Android_migu',
        version: '6.8.8',
        logId: 'cfrom=&appId=h5',
        timestamp: String(Date.now()),
        pacmtoken: getPacmToken(cookie) ?? '',
      },
    })
    const fallbackV3 = async() => {

      const req = httpFetch(`https://music.migu.cn/v3/api/music/audioPlayer/getPlayInfo?dataType=2&copyrightId=${copyrightId}&auditionsFlag=0&toneFlag=${toneFlag}&_=${Date.now()}`, {
        headers: buildV3Headers(cookie),
      })
      const { body } = await req.promise
      let url = body?.data?.playUrl ?? body?.playUrl
      if (!url) throw new Error('mg account: 获取播放链接失败（可能无权限或 Cookie 失效）')
      if (url.startsWith('//')) url = `https:${url}`
      return { url, type }
    }
    return {
      cancelHttp: () => { requestObj.cancelHttp() },
      promise: requestObj.promise.then(({ body }) => {
        const data = decryptListenData(body)
        const info = data?.data ?? {}
        let url = info.url ?? info.playUrl ?? info.listenUrl
        if (!isBodyOk(data) || !url) return fallbackV3()
        if (url.startsWith('//')) url = `https:${url}`
        return { url, type }
      }).catch(fallbackV3),
    }
  }

  return { getUserInfo, getUserPlaylists, getMusicUrl }
}
