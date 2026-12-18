const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '..')
const pkg = require('../package.json')
if (!/^\d+\.\d+\.\d+$/.test(pkg.version) || !Number.isSafeInteger(pkg.versionCode) || pkg.versionCode < 1) throw Error('Invalid version')
const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n')
const release = changelog.split(/^## /m).slice(1).find(part => {
  const heading = part.split('\n', 1)[0]
  return heading === 'v' + pkg.version || heading.startsWith('[' + pkg.version + '] FS Music - ')
})
if (!release) throw Error('Missing version in CHANGELOG.md')
const notes = release.slice(release.indexOf('\n') + 1).trim()
if (!notes) throw Error('Missing release notes')
if (process.env.GITHUB_OUTPUT) {
  fs.mkdirSync(path.join(root, 'release-files'), {recursive:true})
  fs.writeFileSync(path.join(root, 'release-files/release_notes.md'), notes + '\n')
  fs.appendFileSync(process.env.GITHUB_OUTPUT, 'version=' + pkg.version + '\ntag=v' + pkg.version + '\n')
} else console.log('FS Music v' + pkg.version + ': ' + notes.length + ' chars')
