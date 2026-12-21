const levels = [
  ['128', '128k'], ['320', '320k'], ['2000', 'flac'], ['4000', 'flac24bit'],
  ['20201', 'atmos'], ['20501', 'atmos_plus'], ['20900', 'master'],
]

// Search and charts supply N_MINFO; playlists may supply audio records instead.
export function kwQualities(data) {
  const sizes = new Map()
  for (const row of Array.isArray(data) ? data : (data || '').split(';')) {
    const bitrate = typeof row === 'string' ? row.match(/\bbitrate:(\d+)/i)?.[1] : row?.bitrate
    const size = typeof row === 'string' ? row.match(/\bsize:([\d.]+\s*[a-z]*)/i)?.[1] : row?.size
    if (bitrate != null && !sizes.get(String(bitrate))) sizes.set(String(bitrate), size ? String(size).toUpperCase() : null)
  }
  const types = []
  const _types = {}
  for (const [bitrate, type] of levels) {
    if (!sizes.has(bitrate)) continue
    const size = sizes.get(bitrate)
    types.push({ type, size })
    _types[type] = { size }
  }
  return { types, _types }
}
