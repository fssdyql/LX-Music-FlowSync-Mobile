import { NativeEventEmitter, NativeModules } from 'react-native'

const { UserApiModule } = NativeModules

const instances = new Map<string, LX.UserApi.UserApiInfo>()
let instanceSeq = 0
export const loadScript = (info: LX.UserApi.UserApiInfo & { script: string }, dav?: Record<string, string>) => {
  const runtimeId = String(++instanceSeq)
  const { script, ...metadata } = info
  instances.set(runtimeId, metadata)
  UserApiModule.loadScript(runtimeId, {
    ...(dav ? { fsDav: { url: dav.url, username: dav.username, password: dav.password, searchPath: dav.searchPath || '/' } } : {}),
    engine: info.engine ?? 'lx',
    id: info.id,
    name: info.name,
    description: info.description,
    version: info.version ?? '',
    author: info.author ?? '',
    homepage: info.homepage ?? '',
    script,
  })
  return runtimeId
}

export interface SendResponseParams {
  requestKey: string
  error: string | null
  response: {
    statusCode: number
    statusMessage: string
    headers: Record<string, string>
    body: any
  } | null
}
export interface SendActions {
  request: LX.UserApi.UserApiRequestParams
  response: SendResponseParams
}
export const sendAction = <T extends keyof SendActions>(runtimeId: string, action: T, data: SendActions[T]) => {
  if (instances.has(runtimeId)) UserApiModule.sendAction(runtimeId, action, JSON.stringify(data))
}

// export const clearAppCache = CacheModule.clearAppCache as () => Promise<void>

export interface InitParams {
  status: boolean
  errorMessage: string
  info: LX.UserApi.UserApiInfo
}

export interface ResponseParams {
  status: boolean
  errorMessage?: string
  requestKey: string
  result: any
}
export interface UpdateInfoParams {
  name: string
  log: string
  updateUrl: string
}
export interface RequestParams {
  requestKey: string
  url: string
  options: {
    method: string
    data: any
    timeout: number
    headers: any
    binary: boolean
  }
}
export type CancelRequestParams = string

export interface Actions {
  init: InitParams
  request: RequestParams
  cancelRequest: CancelRequestParams
  response: ResponseParams
  showUpdateAlert: UpdateInfoParams
  log: string
}
export type ActionsEvent = { [K in keyof Actions]: { action: K, data: Actions[K] } }[keyof Actions]

export const onScriptAction = (handler: (runtimeId: string, event: ActionsEvent) => void): () => void => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const eventEmitter = new NativeEventEmitter(UserApiModule)
  const eventListener = eventEmitter.addListener('api-action', event => {
    const runtimeId = String(event.runtimeId)
    const loadScriptInfo = instances.get(runtimeId)
    if (!loadScriptInfo) return
    if (event.data) {
      try { event.data = JSON.parse(event.data as string) } catch { return }
    }
    if (event.action == 'init') {
      if (event.data.info) event.data.info = { ...loadScriptInfo, ...event.data.info, id: loadScriptInfo.id }
      else event.data.info = { ...loadScriptInfo }
    } else if (event.action == 'showUpdateAlert') {
      if (!loadScriptInfo?.allowShowUpdateAlert) return
    }
    handler(runtimeId, event as ActionsEvent)
  })

  return () => {
    eventListener.remove()
  }
}

export const destroyRuntime = (runtimeId: string) => {
  if (instances.delete(runtimeId)) UserApiModule.destroyRuntime(runtimeId)
}

export const destroy = () => {
  instances.clear()
  UserApiModule.destroy()
}

// Options are encrypted per installation. Only the actively loaded plugin gets its own values.
export const listDav = (runtimeId: string, key: string, url: string, xml: string) => ({
  request: (UserApiModule.davList(runtimeId, key, url, xml) as Promise<string>).then(body => ({ statusCode: 207, statusMessage: 'Multi-Status', url, headers: {}, body })),
  abort: () => UserApiModule.davCancel(runtimeId, 'list:' + key),
})

export const readPluginOptions = async(id: string): Promise<Record<string, string>> => {
  const raw: string = await NativeModules.FSAccounts.readPluginOptions(id)
  return JSON.parse(raw) as Record<string, string>
}
export const savePluginOptions = async(id: string, values: Record<string, string>) => {
  await NativeModules.FSAccounts.savePluginOptions(id, JSON.stringify(values))
}
