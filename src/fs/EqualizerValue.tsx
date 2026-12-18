import { useEffect, useRef, useState } from 'react'
import { TextInput, TouchableOpacity, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Text from '@/components/common/Text'
import Button from '@/screens/Home/Views/Setting/components/Button'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { parseEqValue } from './equalizer'

interface ValueProps {
  label: string
  value: number
  min: number
  max: number
  unit: string
  integer: boolean
  onChange: (next: number) => void
}

function ValueDialog({ label, value, min, max, unit, integer, onChange, dismiss }: ValueProps & { dismiss: () => void }) {
  const t = useI18n()
  const c = useTheme()
  const dialog = useRef<DialogType>(null)
  const input = useRef<TextInput>(null)
  const [raw, setRaw] = useState(String(value))
  const parsed = parseEqValue(raw, min, max, integer)
  const submitted = useRef(false)
  useEffect(() => { dialog.current?.setVisible(true) }, [])
  const close = () => dialog.current?.setVisible(false)
  const submit = () => {
    if (parsed == null || submitted.current) return
    submitted.current = true
    if (parsed !== value) onChange(parsed)
    close()
  }
  return <Dialog ref={dialog} title={label} onHide={dismiss}>
    <View style={{ paddingHorizontal: 15, paddingVertical: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {min < 0 && <Button onPress={() => {
          setRaw(s => s.startsWith('-') ? s.slice(1) : '-' + s.replace(/^\+/, ''))
          input.current?.focus()
        }}>±</Button>}
        <TextInput ref={input} autoFocus selectTextOnFocus autoCorrect={false} maxLength={12} keyboardType={integer ? 'number-pad' : 'numeric'}
          returnKeyType="done" onSubmitEditing={submit} value={raw} onChangeText={setRaw} accessibilityLabel={label}
          style={{ minWidth: 100, flexGrow: 1, fontSize: 17, textAlign: 'right', paddingVertical: 6, paddingHorizontal: 6,
            color: c['c-font'], borderBottomWidth: 1, borderBottomColor: c['c-primary'] }} />
        {!!unit && <Text size={14}>{unit}</Text>}
      </View>
      <Text size={12} color={c['c-font-label']} style={{ marginVertical: 10 }}>{parsed == null ? t('fs_eq_invalid') + ' ' : ''}{min} – {max}{unit}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Button onPress={close}>{t('fs_cancel')}</Button>
        <Button disabled={parsed == null} onPress={submit}>{t('fs_confirm')}</Button>
      </View>
    </View>
  </Dialog>
}

export default function EqualizerValue(props: ValueProps) {
  const theme = useTheme()
  const [visible, setVisible] = useState(false)
  return <>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={props.label + ' ' + props.value + props.unit}
      hitSlop={{ top: 6, right: 8, bottom: 5, left: 8 }} style={{ minWidth: 54, alignItems: 'flex-end' }} onPress={() => setVisible(true)}>
      <Text size={14} color={theme['c-primary-font']} style={{ textDecorationLine: 'underline' }}>{props.value}{props.unit}</Text>
    </TouchableOpacity>
    {visible && <ValueDialog {...props} dismiss={() => setVisible(false)} />}
  </>
}
