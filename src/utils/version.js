import { httpGet } from '@/utils/request'
import { downloadFile, stopDownload, temporaryDirectoryPath } from '@/utils/fs'
import { getSupportedAbis, installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'

const request = async(url, retryNum = 0) => {
  return new Promise((resolve, reject) => {
    httpGet(url, {
      timeout: 10000,
    }, (err, resp, body) => {
      if (err || resp.statusCode != 200) {
        ++retryNum >= 3
          ? reject(err || new Error(resp.statusMessage || resp.statusCode))
          : request(url, retryNum).then(resolve).catch(reject)
      } else resolve(body)
    })
  })
}

const repo = 'https://github.com/fssdyql/LX-Music-FlowSync-Mobile'
const releaseUrl = 'https://api.github.com/repos/fssdyql/LX-Music-FlowSync-Mobile/releases/latest'
const target = 'arm64-v8a'
export const getVersionInfo = async() => {
  const data = await request(releaseUrl)
  const release = typeof data === 'string' ? JSON.parse(data) : data
  const version = String(release.tag_name || '').replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid FS Music release')
  const apk = release.assets?.find(item => item.name === 'FS-Music-v' + version + '-' + target + '.apk')
  if (!apk || apk.browser_download_url !== repo + '/releases/download/v' + version + '/' + apk.name) throw new Error('Missing FS Music APK')
  const desc = String(release.body || '')
  return { version, desc, description: desc, downloadUrl: apk.browser_download_url, history: [], url: release.html_url }
}
const getTargetAbi = async() => {
  if (!(await getSupportedAbis()).includes(target)) throw new Error('arm64-v8a required')
  return target
}
let downloadJobId = null
const noop = (total, download) => {}
let apkSavePath

export const downloadNewVersion = async(version, onDownload = noop) => {
  const abi = await getTargetAbi()
  const url = repo + '/releases/download/v' + version + '/FS-Music-v' + version + '-' + abi + '.apk'
  let savePath = temporaryDirectoryPath + '/FS-Music.apk'

  if (downloadJobId) stopDownload(downloadJobId)

  const { jobId, promise } = downloadFile(url, savePath, {
    progressInterval: 500,
    connectionTimeout: 20000,
    readTimeout: 30000,
    begin({ statusCode, contentLength }) {
      onDownload(contentLength, 0)
      // switch (statusCode) {
      //   case 200:
      //   case 206:
      //     break
      //   default:
      //     onDownload(null, contentLength, 0)
      //     break
      // }
    },
    progress({ contentLength, bytesWritten }) {
      onDownload(contentLength, bytesWritten)
    },
  })
  downloadJobId = jobId
  return promise.then(() => {
    apkSavePath = savePath
    return updateApp()
  })
}

export const updateApp = async() => {
  if (!apkSavePath) throw new Error('apk Save Path is null')
  await installApk(apkSavePath, APP_PROVIDER_NAME)
}
