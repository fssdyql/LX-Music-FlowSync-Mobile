import { memo } from 'react'
import { View, StyleSheet } from 'react-native'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'

export default memo(({ onConfirm, onHide, dirOnly, selected }: {
  selected?: number
  onConfirm: () => void
  onHide: () => void
  dirOnly: boolean
}) => {
  const t = useI18n()
  const theme = useTheme()

  return (
    <View style={{ ...styles.footer, backgroundColor: theme['c-content-background'] }}>
      <Button style={{ ...styles.footerBtn, width: dirOnly || selected != null ? '50%' : '100%' }} onPress={onHide}>
        <Text color={theme['c-button-font']}>{t('cancel')}</Text>
      </Button>
      {dirOnly || selected != null
        ? <Button disabled={selected === 0} style={{ ...styles.footerBtn, opacity: selected === 0 ? 0.5 : 1 }} onPress={onConfirm}>
            <Text color={theme['c-button-font']}>{t('confirm')}{selected != null ? ' (' + selected + ')' : ''}</Text>
          </Button>
        : null
      }
    </View>
  )
})

const styles = StyleSheet.create({
  footer: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    // borderTopWidth: BorderWidths.normal,
    elevation: 8,
  },
  footerBtn: {
    width: '50%',
    paddingTop: 16,
    paddingBottom: 16,
    alignItems: 'center',
  },
})
