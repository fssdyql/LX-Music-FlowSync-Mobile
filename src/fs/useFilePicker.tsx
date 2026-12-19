import { useRef } from 'react'
import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import { type ReadOptions } from '@/components/common/ChoosePath'
import settingState from '@/store/setting/state'

export type FileTarget = { oem: boolean, localPath?: string }

/** Start the operation only after LX confirms, so cancelling never leaves the caller busy. */
export function useFilePicker() {
  const ref = useRef<FileSelectType>(null)
  const choose = (options: ReadOptions, run: (target: FileTarget) => void) => {
    const mode = settingState.setting['common.useSystemFileSelector']
    if (mode === false) ref.current?.show(options, localPath => run({ oem: false, localPath }))
    else run({ oem: mode === 'oem' })
  }
  return { choose, picker: <FileSelect ref={ref} /> }
}
