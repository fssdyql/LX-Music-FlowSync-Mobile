import { NativeModules, Platform } from 'react-native'
import { toOldMusicInfo } from '@/utils'
import wy from './wy'
import tx from './tx'
import kg from './kg'
import kw from './kw'
import mg from './mg'

const adapters = { wy, tx, kg, kw, mg }
export type Provider = keyof typeof adapters
export const providers = Object.keys(adapters) as Provider[]
export interface RemoteList { id: string, name: string, count: number, author?: string, img?: string }
export interface AccountStatus extends Record<Provider, boolean> { enabled: boolean }
interface Vault {
  status: () => Promise<string>
  save: (patch: string) => Promise<void>
  read: (source: Provider) => Promise<string>
  shield: (enable: boolean) => void
}
const vault = NativeModules.FSAccounts as Vault
export const accountSupported = Platform.OS === 'android' && Number(Platform.Version) >= 23 && !!vault
const empty: AccountStatus = { wy: false, tx: false, kg: false, kw: false, mg: false, enabled: false }
export const getAccountStatus = async(): Promise<AccountStatus> => accountSupported ? JSON.parse(await vault.status()) : empty
export const shield = (enabled: boolean) => vault?.shield(enabled)
export const enableAccountPlayback = async(enabled: boolean) => {
  await saveAccountPatch({ enabled })
}

function validateCookie(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 16384 || !/^[\x20-\x7e]+$/.test(value) || !/^[^=;\s]+=[^;]+/.test(value)) throw new Error('Invalid Cookie')
  return value
}

let revision = 0
let changes = 0
export const accountRevision = () => revision
// Never let a playback request straddle clearing, switching or restoring an account.
async function saveAccountPatch(patch: Record<string, boolean | string>) {
  revision++
  changes++
  try { await vault.save(JSON.stringify(patch)) } finally {
    changes--
    revision++
  }
}
export async function login(source: Provider, input: string) {
  if (!accountSupported) throw new Error('Keystore unavailable')
  const version = revision
  const cookie = validateCookie(input.trim())
  await adapters[source](cookie).getUserInfo()
  if (version !== revision) throw new Error('Account changed')
  await saveAccountPatch({ [source]: cookie })
}
export async function logout(source: Provider) {
  await saveAccountPatch({ [source]: '' })
}
export async function getAccountLists(source: Provider): Promise<RemoteList[]> {
  const version = revision
  const instance = adapters[source](validateCookie(await vault.read(source)))
  const lists = await instance.getUserPlaylists()
  if (version !== revision || !Array.isArray(lists)) throw new Error('Account changed')
  const result = new Map<string, RemoteList>()
  for (const row of lists) {
    if (!row?.id || !row.name || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.id) || ['undefined', 'null'].includes(row.id)) continue
    result.set(String(row.id), { id: String(row.id), name: String(row.name), count: Number(row.count) || 0 })
  }
  return Array.from(result.values())
}

// This function is the only account hook used by playback and downloads.
export async function getAccountUrl(musicInfo: LX.Music.MusicInfo, quality: string): Promise<string | null> {
  const { source } = musicInfo
  if (changes || source === 'local' || !accountSupported || !providers.includes(source as Provider)) return null
  const key = source as Provider
  const version = revision
  try {
    const state = await getAccountStatus()
    if (!state.enabled || !state[key]) return null
    const cookie = validateCookie(await vault.read(key))
    const { url } = await adapters[key](cookie).getMusicUrl(toOldMusicInfo(musicInfo), quality).promise
    if (version !== revision || typeof url !== 'string' || !/^https?:\/\/[^/\s]+\//i.test(url)) return null
    if (!(await getAccountStatus()).enabled || version !== revision || changes) return null
    return url
  } catch { return null }
}

/** Only used by the password-encrypted full backup, never the normal preferences export. */
export async function exportAccounts(): Promise<unknown> {
  const state = await getAccountStatus()
  const cookies: Partial<Record<Provider, string>> = {}
  for (const key of providers) if (state[key]) cookies[key] = await vault.read(key)
  return { version: 1, enabled: state.enabled, cookies }
}
export async function importAccounts(data: unknown): Promise<void> {
  const raw = data as { version: number, enabled: boolean, cookies: Record<string, unknown> }
  if (!raw || raw.version !== 1 || typeof raw.enabled !== 'boolean' || !raw.cookies || typeof raw.cookies !== 'object' || Array.isArray(raw.cookies)) throw new Error('Invalid accounts')
  const patch: Record<string, boolean | string> = { enabled: raw.enabled }
  for (const key of providers) patch[key] = raw.cookies[key] == null ? '' : validateCookie(raw.cookies[key])
  if (!accountSupported) {
    if (Object.keys(raw.cookies).length) throw new Error('Keystore unavailable')
    return
  }
  await saveAccountPatch(patch)
}
