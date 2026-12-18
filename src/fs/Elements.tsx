import PageContent from '@/components/PageContent'
import StatusBar from '@/components/common/StatusBar'
import { type ReactNode, type ComponentProps } from 'react'
import { View, TouchableOpacity, StyleSheet, TextInput, Switch } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { pop } from '@/navigation/utils'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT } from '@/config/constant'

type Glyph = ComponentProps<typeof Icon>['name']
export function GlyphButton({ name, label, onPress, active, disabled }: { name: Glyph, label: string, onPress: () => void, active?: boolean, disabled?: boolean }) {
  const c = useTheme()
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
    <Icon name={name} size={19} color={active ? c['c-primary'] : c['c-font']} />
  </TouchableOpacity>
}
export function PageFrame({ componentId, title, tools, children, onBack }: { componentId: string, title: string, tools?: ReactNode, children: ReactNode, onBack?: () => void }) {
  const t = useI18n()
  const height = scaleSizeH(HEADER_HEIGHT)
  const inset = useStatusbarHeight()
  return <PageContent>
    <StatusBar />
    <View style={{ height: height + inset, paddingTop: inset }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', height }}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('fs_return')} onPress={onBack ?? (() => { void pop(componentId) })} style={{ width: height, height, justifyContent: 'center', alignItems: 'center' }}>
          <Icon name="chevron-left" size={18} />
        </TouchableOpacity>
        <Text size={16} numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>{title}</Text>
        <View style={{ width: height, alignItems: 'center' }}>{tools}</View>
      </View>
    </View>
    {children}
  </PageContent>
}
export function Choice({ items, value, onChange }: { items: string[], value: number, onChange: (index: number) => void }) {
  const c = useTheme()
  return <View style={{ flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c['c-border-background'], marginVertical: 5 }}>
    {items.map((label, i) => <TouchableOpacity key={label} accessibilityRole="tab" accessibilityState={{ selected: value === i }} onPress={() => onChange(i)} style={{ flex: 1, minHeight: 44, paddingHorizontal: 3, paddingVertical: 8, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: value === i ? c['c-primary'] : 'transparent' }}>
      <Text size={13} color={value === i ? c['c-primary-font'] : c['c-font']} style={{ textAlign: 'center', fontWeight: value === i ? '600' : '400' }}>{label}</Text>
    </TouchableOpacity>)}
  </View>
}
export function Caption({ children }: { children: ReactNode }) {
  const c = useTheme()
  return <Text size={13} color={c['c-primary-font']} style={{ paddingTop: 16, paddingBottom: 7, fontWeight: '600' }}>{children}</Text>
}
export function Group({ children }: { children: ReactNode }) {
  return <View style={{ marginBottom: 10 }}>{children}</View>
}
export function RowItem({ glyph, label, hint, value, press, children, last }: { glyph?: Glyph, label: string, hint?: string, value?: string, press?: () => void, children?: ReactNode, last?: boolean }) {
  const c = useTheme()
  const body = <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingVertical: 8, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderColor: c['c-border-background'] }}>
    {glyph && <View style={{ width: 34 }}><Icon name={glyph} size={18} color={c['c-primary']} /></View>}
    <View style={{ flex: 1, paddingRight: 8 }}><Text size={14} numberOfLines={2}>{label}</Text>{hint ? <Text size={12} color={c['c-350']} style={{ marginTop: 3 }} numberOfLines={3}>{hint}</Text> : null}</View>
    {value && <Text size={13} color={c['c-primary-font']} style={{ marginRight: 6 }}>{value}</Text>}
    {children ?? (press && <Icon name="chevron-right" color={c['c-350']} size={14} />)}
  </View>
  return press ? <TouchableOpacity onPress={press} accessibilityRole="button">{body}</TouchableOpacity> : body
}
export function Toggle({ value, set, disabled }: { value: boolean, set: (v: boolean) => void, disabled?: boolean }) {
  const c = useTheme()
  return <Switch value={value} onValueChange={set} disabled={disabled} trackColor={{ false: c['c-border-background'], true: c['c-primary-alpha-200'] }} thumbColor={value ? c['c-primary'] : c['c-350']} />
}
export function Tool({ title, onPress, disabled, primary }: { title: string, onPress: () => void, disabled?: boolean, primary?: boolean }) {
  const c = useTheme()
  return <TouchableOpacity disabled={disabled} accessibilityRole="button" onPress={onPress} style={{ opacity: disabled ? 0.42 : 1, backgroundColor: primary ? c['c-primary'] : c['c-primary-light-700-alpha-500'], borderRadius: 9, minHeight: 40, paddingHorizontal: 13, paddingVertical: 9, justifyContent: 'center', alignItems: 'center' }}>
    <Text size={14} color={primary ? c['c-primary-font-active'] : c['c-primary-font']} style={{ fontWeight: '500' }}>{title}</Text>
  </TouchableOpacity>
}
export function SearchBox({ text, set }: { text: string, set: (s: string) => void }) {
  const c = useTheme()
  const t = useI18n()
  return <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c['c-primary-light-700-alpha-500'], borderRadius: 10, paddingLeft: 12, marginVertical: 6 }}>
    <Icon name="search-2" color={c['c-350']} size={17} />
    <TextInput style={{ flex: 1, minHeight: 42, fontSize: 14, color: c['c-font'], paddingHorizontal: 10 }} placeholderTextColor={c['c-350']} placeholder={t('fs_find')} value={text} onChangeText={set} />
    {!!text && <GlyphButton name="close" label={t('fs_clear')} onPress={() => set('')} />}
  </View>
}
export function Empty({ icon, title, hint }: { icon: Glyph, title: string, hint?: string }) {
  const c = useTheme()
  return <View style={{ alignItems: 'center', marginVertical: 52, paddingHorizontal: 20 }}>
    <View style={{ width: 74, height: 74, borderRadius: 37, alignItems: 'center', justifyContent: 'center', marginBottom: 15, backgroundColor: c['c-primary-light-700-alpha-500'] }}><Icon name={icon} size={34} color={c['c-primary']} /></View>
    <Text size={16}>{title}</Text>{hint && <Text size={13} color={c['c-350']} style={{ textAlign: 'center', marginTop: 6 }}>{hint}</Text>}
  </View>
}
