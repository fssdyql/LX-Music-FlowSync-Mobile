import { sizeFormate } from '../../common'

// File records carry the per-tier byte counts; maxBrLevel alone has no size information.
export function wyQualities(song, privilege) {
  const types = []
  const _types = {}
  const level = privilege?.maxBrLevel
  const max = Number(privilege?.maxbr)
  const add = (type, file, advertised) => {
    const bytes = Number(file?.size)
    const size = Number.isFinite(bytes) && bytes > 0 ? sizeFormate(bytes) : null
    if (!size && !advertised) return
    types.push({ type, size })
    _types[type] = { size }
  }
  add('128k', song.l ?? song.m, max >= 128000)
  add('320k', song.h, max >= 320000)
  add('flac', song.sq, max >= 999000)
  add('flac24bit', song.hr, ['hires', 'jyeffect', 'jymaster'].includes(level))
  add('atmos', song.je, level === 'jyeffect')
  add('master', song.jm, level === 'jymaster')
  return { types, _types }
}
