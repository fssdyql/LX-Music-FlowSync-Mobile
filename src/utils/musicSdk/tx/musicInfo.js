import { httpFetch } from '../../request'
import { formatPlayTime } from '../../index'
import { txQualities } from './qualities'

const getSinger = (singers) => {
  let arr = []
  singers.forEach(singer => {
    arr.push(singer.name)
  })
  return arr.join('、')
}

export const requestTrackInfo = (songmid, timeout = 15000) => {
  const request = httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'post',
    timeout,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; MSIE 9.0; Windows NT 6.1; WOW64; Trident/5.0)',
    },
    body: {
      comm: {
        ct: '19',
        cv: '1859',
        uin: '0',
      },
      req: {
        module: 'music.pf_song_detail_svr',
        method: 'get_song_detail_yqq',
        param: {
          song_type: 0,
          song_mid: songmid,
        },
      },
    },
  })
  return {
    cancel: request.cancelHttp,
    promise: request.promise.then(({ statusCode, body }) => {
      if (statusCode !== 200 || body?.code != 0 || body.req?.code != 0) throw new Error('获取歌曲信息失败')
      return body.req.data.track_info
    }),
  }
}

export default (songmid) => {
  return requestTrackInfo(songmid).promise.then(item => {
    if (!item.file?.media_mid) return null

    const { types, _types } = txQualities(item.file)
    let albumId = ''
    let albumName = ''
    if (item.album) {
      albumName = item.album.name
      albumId = item.album.mid
    }
    return {
      singer: getSinger(item.singer),
      name: item.title,
      albumName,
      albumId,
      source: 'tx',
      interval: formatPlayTime(item.interval),
      songId: item.id,
      albumMid: item.album?.mid ?? '',
      strMediaMid: item.file.media_mid,
      songmid: item.mid,
      img: (albumId === '' || albumId === '空')
        ? item.singer?.length ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${item.singer[0].mid}.jpg` : ''
        : `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumId}.jpg`,
      types,
      _types,
      typeUrl: {},
    }
  })
}

