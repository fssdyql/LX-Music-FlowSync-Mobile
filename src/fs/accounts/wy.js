import { httpClient } from './transport'
import { weapi } from '@/utils/musicSdk/wy/utils/crypto'

const httpFetch = httpClient('wy')

export default function createAccount(userCookie) {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

  const buildHeaders = (cookie) => ({
    'User-Agent': UA,
    origin: 'https://music.163.com',
    Referer: 'https://music.163.com',
    cookie,
  })

  const wPost = async(url, data, cookie = userCookie) => {
    const req = httpFetch(url, {
      method: 'post',
      headers: buildHeaders(cookie),
      form: weapi(data),
    })
    return req.promise
  }

  const QUALITY_LEVEL = {
    '128k': 'standard',
    '192k': 'higher',
    '320k': 'exhigh',
    flac: 'lossless',
    flac24bit: 'hires',
    hires: 'hires',
    atmos: 'jyeffect',
    master: 'jymaster',
  }

  const getUserInfo = async(cookieOverride) => {
    const { body } = await wPost('https://music.163.com/weapi/w/nuser/account/get', {}, cookieOverride ?? userCookie)
    if (body?.code !== 200 || !body.profile) throw new Error('wy: 获取用户信息失败，Cookie 可能已失效')
    return {
      uid: String(body.account?.id ?? body.profile.userId),
      nickname: body.profile.nickname ?? '',
      avatar: body.profile.avatarUrl ?? '',
    }
  }

  const getUserPlaylists = async() => {
    const user = await getUserInfo()
    const { body } = await wPost('https://music.163.com/weapi/user/playlist', {
      uid: user.uid,
      limit: 200,
      offset: 0,
      includeVideo: true,
    })
    if (body?.code !== 200) throw new Error('wy: 获取歌单列表失败')
    return (body.playlist ?? []).map(p => ({
      id: String(p.id),
      name: p.name,
      count: p.trackCount,
      img: p.coverImgUrl,
      author: p.creator?.nickname ?? '',
    }))
  }

  const getMusicUrl = (songInfo, type) => {
    const cookie = userCookie

    const level = QUALITY_LEVEL[type]
    if (!level) {
      return {
        cancelHttp: () => {},
        promise: Promise.reject(new Error(`wy account: 不支持的音质 ${type}`)),
      }
    }
    const requestObj = httpFetch('https://music.163.com/weapi/song/enhance/player/url/v1', {
      method: 'post',
      headers: buildHeaders(cookie),
      form: weapi({
        ids: `[${songInfo.songmid}]`,
        level,
        encodeType: 'flac',
      }),
    })
    return {
      cancelHttp: () => { requestObj.cancelHttp() },
      promise: requestObj.promise.then(({ body }) => {
        const data = body?.data?.[0]
        if (body?.code !== 200 || !data?.url) return Promise.reject(new Error('wy account: 获取播放链接失败'))

        if (data.level && data.level !== level) return Promise.reject(new Error(`wy account: 账号无 ${type} 权限（实际返回 ${data.level}）`))
        return { url: data.url, type }
      }),
    }
  }

  return { getUserInfo, getUserPlaylists, getMusicUrl }
}
