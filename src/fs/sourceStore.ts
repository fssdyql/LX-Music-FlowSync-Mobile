import { NativeModules } from 'react-native'
import { parsePlugin, resolvePluginUrl, type FeedItem, type PluginPackage } from '@/core/engines/pluginFile'
import { installSourceBatch } from '@/utils/data'
import { setUserApiList } from '@/core/userApi'
import { getSelectedSources } from '@/core/apiSource'
import { startSources } from '@/core/engines/runtime'
import { getData, saveData } from '@/plugins/storage'

const key = 'musicFree.subscriptions'
export interface Feed { title: string, url: string, checked: number, count: number }
export const readFeeds = async() => (await getData<Feed[]>(key)) ?? []
export const saveFeeds = async(feeds: Feed[]) => saveData(key, feeds)
export async function readSourceFile(oem: boolean, localPath?: string): Promise<string | null> {
  const data = await NativeModules.FsDocuments.select('', null, null, false, oem, localPath ?? null)
  return typeof data === 'string' ? data : null
}
export async function getSourceText(address: string) {
  const url = resolvePluginUrl(address)
  const cancel = new AbortController()
  const timeout = setTimeout(() => cancel.abort(), 18000)
  try {
    const response = await fetch(url, { credentials: 'omit', signal: cancel.signal })
    if (!response.ok || (response.url && !/^https:\/\//i.test(response.url))) throw Error('fs_error_network')
    if (Number(response.headers.get('content-length')) > 4 * 1024 * 1024) throw Error('fs_too_large')
    const value = await response.text()
    if (value.length > 4 * 1024 * 1024) throw Error('fs_too_large')
    return value
  } finally { clearTimeout(timeout) }
}
export async function installPackages(packages: PluginPackage[]) {
  const { installed, list } = await installSourceBatch(packages)
  setUserApiList(list)
  const selected = getSelectedSources()
  const changed = installed.filter(x => selected.includes(x.id)).map(x => x.id)
  if (changed.length) startSources(changed)
  return installed
}
export async function installItems(items: FeedItem[], progress: (n: number) => void) {
  const failed: FeedItem[] = []
  const packages: PluginPackage[] = []
  for (let i = 0; i < items.length; i += 3) {
    const part = items.slice(i, i + 3)
    const results = await Promise.allSettled(part.map(async row => parsePlugin(await getSourceText(row.url), 'mf', row.url, row)))
    results.forEach((v, index) => {
      if (v.status === 'fulfilled') packages.push(v.value)
      else failed.push(part[index])
    })
    progress(packages.length + failed.length)
  }
  if (packages.length) await installPackages(packages)
  return { success: packages.length, failed }
}
