import { Alert } from 'react-native'
import type { SelectedFile } from '@/utils/fs'
import type { Engine } from '@/core/engines/pluginFile'
import { toast } from '@/utils/tools'
import { prepareSourceFiles } from './importFiles'
import { installPackages, readSourceFile } from './sourceStore'

export async function importSourceFiles(files: SelectedFile[], engine: Engine) {
  const t = global.i18n.t.bind(global.i18n)
  const { packages, failed } = await prepareSourceFiles(files, engine, async path => (await readSourceFile(false, path)) ?? '')
  const skipped = failed.length ? t('fs_import_skipped') + ' (' + failed.length + ')\n' + failed.join('、') : ''
  if (!packages.length) { Alert.alert(t('fs_import_error'), skipped); return }
  const names = packages.map(item => [item.name, item.version].filter(Boolean).join(' · '))
  const message = [t('fs_import_review_hint'), names.join('\n'), skipped].filter(Boolean).join('\n\n')
  const accepted = await new Promise<boolean>(resolve => Alert.alert(t('fs_review_files') + ' (' + packages.length + ')', message, [
    { text: t('cancel'), style: 'cancel', onPress: () => resolve(false) },
    { text: t('fs_import'), onPress: () => resolve(true) },
  ], { cancelable: false }))
  if (!accepted) return
  await installPackages(packages)
  toast(t('fs_import_success') + ' (' + packages.length + ')')
}
