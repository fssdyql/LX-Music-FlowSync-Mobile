import { TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { openLibrary } from './LibraryRoute'
export default function DrawerTools({ compact = false, afterClose }: { compact?: boolean, afterClose?: (action: () => void) => void }) {
  const c = useTheme()
  const t = useI18n()
  return <View style={{ flexDirection: compact ? 'column' : 'row', marginHorizontal: compact ? 4 : 12, paddingVertical: 6, borderTopWidth: 0.5, borderTopColor: c['c-border-background'] }}>
    {(['history', 'downloads'] as const).map(page => {
      const label = t(page === 'history' ? 'fs_history' : 'fs_downloads')
      return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} key={page} onPress={() => { if (afterClose) afterClose(() => openLibrary(page)); else openLibrary(page) }} style={{ flex: compact ? undefined : 1, minHeight: 46, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={page === 'history' ? 'music_time' : 'download-2'} size={19} color={c['c-primary']} />
        {!compact && <Text size={14} numberOfLines={1} style={{ marginLeft: 8, flexShrink: 1 }}>{label}</Text>}
      </TouchableOpacity>
    })}
  </View>
}
