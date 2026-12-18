import { listDav, onScriptAction, sendAction, type ResponseParams, type UpdateInfoParams, type RequestParams } from '@/utils/nativeModules/userApi'
import { log, setUserApiList } from '@/core/userApi'
import { bindTransport, markReady } from '@/core/engines/runtime'
import BackgroundTimer from 'react-native-background-timer'
import { fetchData } from './request'
import { getUserApiList } from '@/utils/data'
import { confirmDialog, openUrl, tipDialog } from '@/utils/tools'


export default async(setting: LX.AppSetting) => {
  const userApiRequestMap = new Map<string, { resolve: (value: ResponseParams['result']) => void, reject: (error: Error) => void, timeout: number }>()
  const scriptRequestMap = new Map<string, { request: Promise<any>, abort: () => void }>()

  const cancelRequest = (requestKey: string, message: string) => {
    const target = scriptRequestMap.get(requestKey)
    if (!target) return
    scriptRequestMap.delete(requestKey)
    target.abort()
  }
  const sendScriptRequest = (runtimeId: string, requestKey: string, url: string, options: RequestParams['options']) => {
    const key = runtimeId + ':' + requestKey
    if (!/^https?:\/\//i.test(url)) {
      sendAction(runtimeId, 'response', { error: 'Invalid protocol', requestKey, response: null })
      return
    }
    const req = options.method?.toUpperCase() === 'PROPFIND'
      ? listDav(runtimeId, requestKey, url, String((options as { body?: string }).body ?? ''))
      : fetchData(url, { ...options, credentials: 'omit' })
    req.request.then(response => {
      // console.log(response)
      sendAction(runtimeId, 'response', {
        error: null,
        requestKey,
        response,
      })
    }).catch(err => {
      sendAction(runtimeId, 'response', {
        error: err.message,
        requestKey,
        response: null,
      })
    }).finally(() => {
      scriptRequestMap.delete(key)
    })
    scriptRequestMap.set(key, req)
  }
  let sequence = 0
  bindTransport(async(runtimeId, data) => {
    const requestKey = runtimeId + ':' + (++sequence)
    return new Promise<ResponseParams['result']>((resolve, reject) => {
      const timeout = BackgroundTimer.setTimeout(() => {
        if (userApiRequestMap.delete(requestKey)) reject(new Error('Request timeout'))
      }, 12000)
      userApiRequestMap.set(requestKey, { resolve, reject, timeout })
      sendAction(runtimeId, 'request', { requestKey, data })
    })
  }, runtimeId => {
    const prefix = runtimeId + ':'
    for (const [key, entry] of userApiRequestMap) {
      if (!key.startsWith(prefix)) continue
      userApiRequestMap.delete(key)
      BackgroundTimer.clearTimeout(entry.timeout)
      entry.reject(new Error('Source changed'))
    }
    for (const [key, entry] of scriptRequestMap) {
      if (!key.startsWith(prefix)) continue
      scriptRequestMap.delete(key)
      entry.abort()
    }
  })
  const handleUserApiResponse = (runtimeId: string, { status, result, requestKey, errorMessage }: ResponseParams) => {
    if (!requestKey.startsWith(runtimeId + ':')) return
    const target = userApiRequestMap.get(requestKey)
    if (!target) return
    userApiRequestMap.delete(requestKey)
    BackgroundTimer.clearTimeout(target.timeout)
    if (status) target.resolve(result)
    else target.reject(new Error(errorMessage ?? 'failed'))
  }
  const showUpdateAlert = ({ name, log, updateUrl }: UpdateInfoParams) => {
    if (updateUrl) {
      void confirmDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${log}`,
        // selection: true,
        // showCancel: true,
        confirmButtonText: global.i18n.t('user_api_update_alert_open_url'),
        cancelButtonText: global.i18n.t('close'),
      }).then(confirm => {
        if (!confirm) return
        setTimeout(() => {
          void openUrl(updateUrl)
        }, 300)
      })
    } else {
      void tipDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${log}`,
        // selection: true,
        btnText: global.i18n.t('ok'),
      })
    }
  }

  onScriptAction((runtimeId, event) => {
    // console.log('script actuon: ', event)
    switch (event.action) {
      case 'init':
        if ((event as unknown as { errorMessage?: string }).errorMessage) event.data.errorMessage = (event as unknown as { errorMessage: string }).errorMessage
        markReady(runtimeId, event.data.status, event.data.info, event.data.errorMessage)
        break
      case 'response':
        handleUserApiResponse(runtimeId, event.data)
        break
      case 'request':
        sendScriptRequest(runtimeId, event.data.requestKey, event.data.url, event.data.options)
        break
      case 'cancelRequest':
        cancelRequest(runtimeId + ':' + event.data, 'request canceled')
        break
      case 'showUpdateAlert':
        showUpdateAlert(event.data)
        break
      case 'log':
        switch ((event as unknown as { type: keyof typeof log }).type) {
          case 'log':
          case 'info':
            log.info((event as unknown as { log: string }).log)
            break
          case 'error':
            log.error((event as unknown as { log: string }).log)
            break
          case 'warn':
            log.warn((event as unknown as { log: string }).log)
            break
          default:
            break
        }
        break
      default:
        break
    }
  })

  setUserApiList(await getUserApiList())
}
