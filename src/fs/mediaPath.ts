// Keep SAF grants intact; encode only raw filesystem paths for Android Uri.parse.
export function localUri(value: string): string {
  if (/^content:\/\/[^/]+\//i.test(value)) return value
  if (/^file:\/\//i.test(value)) return value.replace(/ /g, '%20').replace(/#/g, '%23').replace(/\?/g, '%3F')
  if (value.startsWith('/')) return 'file://' + value.split('/').map(encodeURIComponent).join('/')
  return ''
}
