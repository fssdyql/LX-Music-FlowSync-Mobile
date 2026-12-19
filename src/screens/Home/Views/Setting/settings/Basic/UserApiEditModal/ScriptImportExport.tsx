import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import { USER_API_SOURCE_FILE_EXT_RXP } from '@/config/constant'
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { importSourceFiles } from '@/fs/importSources'
import { toast } from '@/utils/tools'
import { handleImportLocalFile } from './action'

export interface ScriptImportExportType { import: () => void }

export default forwardRef<ScriptImportExportType, {}>((_, ref) => {
  const picker = useRef<FileSelectType>(null)
  useImperativeHandle(ref, () => ({
    import() {
      picker.current?.show({
        title: global.i18n.t('user_api_import_desc'),
        filter: USER_API_SOURCE_FILE_EXT_RXP,
        onFiles(files) {
          void importSourceFiles(files, 'lx').catch(() => toast(global.i18n.t('fs_import_error'), 'long'))
        },
      }, handleImportLocalFile)
    },
  }))
  return <FileSelect ref={picker} />
})
