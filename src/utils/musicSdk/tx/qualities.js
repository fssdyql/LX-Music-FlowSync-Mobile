import { sizeFormate } from '../../index'

export function txQualities(file) {
  const types = []
  const _types = {}
  const add = (type, bytes) => {
    const count = Number(bytes)
    if (!Number.isFinite(count) || count <= 0) return
    const size = sizeFormate(count)
    types.push({ type, size })
    _types[type] = { size }
  }
  add('128k', file?.size_128mp3)
  add('320k', file?.size_320mp3)
  add('flac', file?.size_flac)
  // QQ reports one byte count. LX providers can require either key in _types.
  add('flac24bit', file?.size_hires)
  add('hires', file?.size_hires)
  add('atmos', file?.size_new?.[1])
  add('atmos_plus', file?.size_new?.[2])
  add('master', file?.size_new?.[0])
  return { types, _types }
}
