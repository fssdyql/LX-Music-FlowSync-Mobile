import { View } from 'react-native'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

interface Action {
  label: string
  onPress: () => void
  disabled?: boolean
}

export default function SettingsDialogActions({ cancel, confirm }: { cancel: Action, confirm?: Action }) {
  const theme = useTheme()
  const button = ({ label, onPress, disabled }: Action) => (
    <Button disabled={disabled} onPress={onPress} style={{ ...styles.button, opacity: disabled ? 0.5 : 1, backgroundColor: theme['c-button-background'] }}>
      <Text size={14} numberOfLines={1} color={theme['c-button-font']}>{label}</Text>
    </Button>
  )
  return <View style={styles.row}>{button(cancel)}{confirm && button(confirm)}</View>
}

const styles = createStyle({
  row: { flexDirection: 'row', justifyContent: 'center', paddingBottom: 15, paddingLeft: 15, paddingTop: 10 },
  button: { flex: 1, padding: 10, alignItems: 'center', borderRadius: 4, marginRight: 15 },
})
