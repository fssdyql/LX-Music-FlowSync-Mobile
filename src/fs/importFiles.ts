import type { SelectedFile } from '@/utils/fs'
import { parsePlugin, type PluginPackage, type Engine } from '@/core/engines/pluginFile'

// Read sequentially so the provider is not asked to open the whole selection at once.
export async function prepareSourceFiles(files: SelectedFile[], engine: Engine, read: (path: string) => Promise<string>) {
  const packages: PluginPackage[] = []
  const failed: string[] = []
  const seen = new Set<string>()
  for (const { name, path } of files) {
    if (seen.has(path)) continue
    seen.add(path)
    try {
      if (name && !/\.(?:js|cjs|mjs|json)$/i.test(name)) throw Error('fs_bad_plugin')
      const script = await read(path)
      if (!script || script.length > 4 * 1024 * 1024) throw Error('fs_too_large')
      packages.push(parsePlugin(script, engine))
    } catch { failed.push(name || path.split('/').pop() || '?') }
  }
  return { packages, failed }
}
