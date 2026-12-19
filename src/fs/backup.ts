import { flushDownloads, hasDownloads } from './downloadQueue'
import { NativeModules } from 'react-native'
import Storage from '@react-native-async-storage/async-storage'
import { exportAccounts, importAccounts } from './accounts'
import { flushHistory } from './history'
import { exclusiveStorage } from '@/plugins/storage'

export const documents = NativeModules.FsDocuments as {
  select: (name: string, text: string | null, password: string | null, encrypted: boolean, oem: boolean, localPath: string | null) => Promise<string | boolean | null>
}
type Row = [string, string]
interface Archive {
  type: 'fs-music-backup'
  version: 1
  entries: Row[]
  accounts: unknown
}
async function snapshot(): Promise<Archive> {
  const keys = await Storage.getAllKeys()
  const entries: Row[] = []
  for (const [key, value] of await Storage.multiGet(keys)) {
    if (value != null) entries.push([key, value])
  }
  return { type: 'fs-music-backup', version: 1, entries, accounts: await exportAccounts() }
}
export async function backup(password: string, oem = false, localPath?: string) {
  await Promise.all([flushHistory(), flushDownloads()])
  const payload = await exclusiveStorage(snapshot)
  return await documents.select('FS-Music-' + new Date().toISOString().slice(0, 10) + '.fsmb', JSON.stringify(payload), password, true, oem, localPath ?? null)
}
export async function readArchive(password: string, oem = false, localPath?: string) {
  const contents = await documents.select('', null, password, true, oem, localPath ?? null)
  if (typeof contents !== 'string') return null
  const archive = JSON.parse(contents) as Archive
  if (archive?.type !== 'fs-music-backup' || archive.version !== 1 || !Array.isArray(archive.entries) || !archive.entries.length || !('accounts' in archive)) throw Error('Invalid archive')
  const keys = new Set<string>()
  for (const row of archive.entries) {
    if (!Array.isArray(row) || row.length !== 2 || !row[0] || typeof row[0] !== 'string' || typeof row[1] !== 'string' || keys.has(row[0])) throw Error('Invalid record')
    keys.add(row[0])
  }
  // Validate both generations of storage chunks before touching the live database.
  const byKey = new Map(archive.entries)
  const used = new Set<string>()
  for (const [key, value] of archive.entries) {
    if (key.startsWith('@___PART_A___') || key.startsWith('@___PART___')) continue
    const parts: unknown = value.startsWith('@___PART_A___') ? JSON.parse(value.slice('@___PART_A___'.length))
      : value.startsWith('@___PART___') ? value.slice('@___PART___'.length).split(',') : null
    if (parts === null) continue
    if (!Array.isArray(parts) || !parts.length) throw Error('Invalid storage index')
    for (const part of parts) {
      if (typeof part !== 'string' || !byKey.has(part) || used.has(part)) throw Error('Missing or repeated storage chunk')
      used.add(part)
    }
    JSON.parse(parts.map(p => byKey.get(p)).join(''))
  }
  return archive
}
async function apply(archive: Archive) {
  const keys = new Set(archive.entries.map(row => row[0]))
  const remove = (await Storage.getAllKeys()).filter(key => !keys.has(key))
  await importAccounts(archive.accounts)
  if (archive.entries.length) await Storage.multiSet(archive.entries)
  if (remove.length) await Storage.multiRemove(remove)
}
export async function restore(archive: Archive) {
  if (hasDownloads()) throw Error('Downloads in progress')
  await Promise.all([flushHistory(), flushDownloads()])
  await exclusiveStorage(async() => {
    if (hasDownloads()) throw Error('Downloads in progress')
    const previous = await snapshot()
    try { await apply(archive) } catch (err) {
      await apply(previous)
      throw err
    }
  }, true)
}
