import esbuild from 'esbuild'
import { fileURLToPath } from 'node:url'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
const root = dirname(fileURLToPath(import.meta.url))
const result = await esbuild.build({ absWorkingDir: root, entryPoints: ['index.js'], bundle: true, target: 'es2020', platform: 'browser', format: 'iife', write: false, metafile: true, minify: true, legalComments: 'eof', charset: 'ascii' })
const licenses = new Map()
for (const file of Object.keys(result.metafile.inputs)) {
  if (!file.startsWith('node_modules/')) continue
  let path = dirname(join(root, file))
  while (path !== root && !existsSync(join(path, 'package.json'))) path = dirname(path)
  while (path !== root) {
    if (existsSync(join(path,'package.json'))) {
      const pkg = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))
      if (pkg.name && pkg.version) {
        const name = pkg.name + '@' + pkg.version
        if (!licenses.has(name)) {
          const license = ['LICENSE','LICENSE.md','LICENSE.txt','License','License.md','license','license.md','LICENSE-MIT.txt','LICENCE','LICENSE-MIT'].map(f => join(path, f)).find(existsSync)
          licenses.set(name, license ? readFileSync(license, 'utf8').trim() : String(pkg.license || 'See package license'))
        }
        break
      }
    }
    path = dirname(path)
  }
}
const assets = join(root,'../../android/app/src/main/assets')
writeFileSync(join(assets,'script/mf-runtime.js'),result.outputFiles[0].contents)
writeFileSync(join(assets,'mf-notices.txt'),Array.from(licenses,([name,text])=>name+'\n'+text).join('\n\n')+'\n')
console.log('MF runtime bytes:',result.outputFiles[0].contents.length,'dependencies:',licenses.size)
