const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const dependencies = require('../package.json').dependencies
const root = path.resolve(__dirname, '..')
for (const name of ["react-native-track-player","react-native-file-system","react-native-local-media-metadata","react-native-background-timer"]) {
  const dest = path.join(root, 'node_modules', name)
  let manifest = fs.existsSync(path.join(dest, 'package.json')) ? require(path.join(dest, 'package.json')) : null
  if (manifest && fs.existsSync(path.join(dest, manifest.types || manifest.main)) && fs.existsSync(path.join(dest, manifest['react-native'] || manifest.main))) continue
  const spec = dependencies[name].match(/^github:lyswhut\/(react-native-[a-z-]+)#([a-f0-9]{40})$/)
  if (!spec || name !== spec[1]) throw Error('Expected a pinned version for ' + name)
  const temp = fs.mkdtempSync(path.join(root, 'node_modules', '.fs-src-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: temp, stdio: ['ignore', 'pipe', 'inherit'], timeout: 30000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }}).toString().trim()
    git('init', '--quiet')
    git('fetch', '--quiet', '--depth=1', 'https://github.com/lyswhut/' + name + '.git', spec[2])
    if (git('rev-parse', 'FETCH_HEAD') !== spec[2]) throw Error('Revision mismatch')
    git('checkout', '--quiet', '--detach', 'FETCH_HEAD')
    if (!manifest) {
      fs.mkdirSync(dest, { recursive: true })
      for (const file of ['android', 'ios', 'package.json', 'index.js', 'index.d.ts', 'react-native.config.js', 'lib', 'dist', 'LICENSE']) {
        const from = path.join(temp, file)
        if (fs.existsSync(from)) fs.cpSync(from, path.join(dest, file), { recursive: true })
      }
      manifest = JSON.parse(fs.readFileSync(path.join(dest, 'package.json'), 'utf8'))
      if (manifest.main && fs.existsSync(path.join(dest, manifest.main)) && (!manifest.types || fs.existsSync(path.join(dest, manifest.types)))) continue
    }
    const src = path.join(temp, 'src')
    const entry = ['index.ts', 'index.tsx', 'index.js'].find(f => fs.existsSync(path.join(src, f)))
    if (!entry) throw Error('No source entry in ' + name)
    fs.cpSync(src, path.join(dest, 'src'), { recursive: true })
    manifest.main = manifest['react-native'] = './src/' + entry
    if (entry.endsWith('ts') || entry.endsWith('tsx')) manifest.types = manifest.main
    delete manifest.exports
    fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify(manifest, null, 2))
    console.log('Prepared ' + name + ' ' + spec[2])
  } finally { fs.rmSync(temp, { recursive: true, force: true }) }
}
