import { Fragment, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { MenuToggle, ValueMenu } from '@/components/ui/NativeMenu'
import { Skeleton } from '@/components/ui/Skeleton'
import { Switch } from '@/components/ui/Switch'
import { useTheme } from '@/theme/theme'
import { radius, spacing, withAlpha } from '@/theme/tokens'

export const GROUPED_ROW_HEIGHT = 56

// Muse's settings: an outline icon in the text's colour before the label, labels of 17, cards of 24.
const ROW_ICON = 22
const ROW_ICON_GAP = 14
const LABEL = { fontSize: 17, lineHeight: 22, letterSpacing: -0.2 } as const

export function Card({ children }: { children: ReactNode }) {
    const theme = useTheme()
    return <View style={{ borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: theme.card, overflow: 'hidden' }}>{children}</View>
}

export function Separator({ inset = spacing.lg }: { inset?: number }) {
    const theme = useTheme()
    return <View style={{ height: 1, marginStart: inset, marginEnd: spacing.lg, backgroundColor: theme.border }} />
}

// Under a card, a line that says what it does.
export function CardFooter({ children }: { children: ReactNode }) {
    return (
        <AppText variant="footnote" tone="muted" style={{ marginTop: -spacing.md, paddingHorizontal: spacing.lg + spacing.xs }}>
            {children}
        </AppText>
    )
}

export function SectionTitle({ children }: { children: string }) {
    return (
        <AppText variant="footnote" tone="muted" medium style={{ paddingHorizontal: spacing.lg }}>
            {children}
        </AppText>
    )
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
    return (
        <View style={{ gap: spacing.sm }}>
            {title && <SectionTitle>{title}</SectionTitle>}
            <Card>{children}</Card>
        </View>
    )
}

// The cards of a list, a hairline between their rows.
export function Rows({ children }: { children: ReactNode[] }) {
    const rows = children.filter(Boolean)
    return rows.map((row, index) => (
        <Fragment key={index}>
            {index > 0 && <Separator />}
            {row}
        </Fragment>
    ))
}

type MenuOption<T extends string> = { value: T; label: string }

type SettingsRowProps = {
    label: string
    value?: string
    // How many lines a long value may take.
    valueLines?: number
    // Drawn just before the value, a provider's logo before its model.
    valueIcon?: ReactNode
    // The value is still on its way: a placeholder holds its place.
    loading?: boolean
    icon?: IconName
    accessory?: 'external' | 'chevron'
    // A control drawn in the place of the value.
    trailing?: ReactNode
    // A choice of two or three values: its value and ⌃⌄ open the system menu in place. Several may be ticked
    // when `selected` is a list: `value` then sums them up.
    menu?: { options: MenuOption<string>[]; selected: string | readonly string[]; onPick: (value: string) => void }
    tone?: 'default' | 'warning' | 'destructive'
    disabled?: boolean
    onPress?: () => void
    testID?: string
}

const ROW_STYLE = { flexDirection: 'row', alignItems: 'center', gap: ROW_ICON_GAP, minHeight: GROUPED_ROW_HEIGHT, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm } as const

// The inset that lines a separator up with the label of a row that has an icon.
export const ICON_ROW_INSET = spacing.lg + ROW_ICON + ROW_ICON_GAP

function RowIcon({ name, color }: { name: IconName; color: string }) {
    return <Icon name={name} size={ROW_ICON} color={color} />
}

export function SettingsRow({ label, value, valueLines = 1, valueIcon, loading, icon, accessory, trailing, menu, tone = 'default', disabled, onPress, testID }: SettingsRowProps) {
    const theme = useTheme()
    const trailingSymbol: IconName | null = accessory === 'external' ? 'arrow-up-right' : accessory === 'chevron' ? 'chevron-right' : null
    const valueText = (
        <AppText variant="body" tone="muted" numberOfLines={valueLines} style={[LABEL, { flexShrink: 1, textAlign: 'right' }]}>
            {value}
        </AppText>
    )
    const label17 = (
        <AppText variant="body" tone={tone} numberOfLines={1} style={[LABEL, { flexShrink: 0, maxWidth: '70%' }]}>
            {label}
        </AppText>
    )
    if (menu) {
        const ticked = typeof menu.selected === 'string' ? [menu.selected] : menu.selected
        const chosen = menu.options.find(option => ticked.includes(option.value))
        return (
            <View testID={testID} style={ROW_STYLE}>
                {icon && <RowIcon name={icon} color={tone === 'destructive' ? theme.destructive : tone === 'warning' ? theme.warning : theme.foreground} />}
                {label17}
                <View style={{ flex: 1 }} />
                <ValueMenu label={label} value={value ?? chosen?.label ?? ''}>
                    {menu.options.map(option => (
                        <MenuToggle key={option.value} label={option.label} isOn={ticked.includes(option.value)} onChange={() => menu.onPick(option.value)} />
                    ))}
                </ValueMenu>
            </View>
        )
    }
    const content = (
        <>
            {icon && <RowIcon name={icon} color={tone === 'destructive' ? theme.destructive : tone === 'warning' ? theme.warning : theme.foreground} />}
            {label17}
            <View style={{ flex: 1 }} />
            {trailing}
            {loading ? (
                <Skeleton style={{ width: 72, height: 14 }} />
            ) : value && valueIcon ? (
                <View style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {valueIcon}
                    {valueText}
                </View>
            ) : value ? (
                valueText
            ) : null}
            {trailingSymbol && <Icon name={trailingSymbol} size={accessory === 'chevron' ? 17 : 15} color={accessory === 'chevron' ? withAlpha(theme.foreground, 0.4) : theme.mutedForeground} />}
        </>
    )

    if (!onPress) return <View testID={testID} style={ROW_STYLE}>{content}</View>
    return (
        <Pressable testID={testID} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={({ pressed }) => [ROW_STYLE, { backgroundColor: pressed ? theme.muted : 'transparent', opacity: disabled ? 0.45 : 1 }]}>
            {content}
        </Pressable>
    )
}

type SwitchRowProps = {
    label: string
    // A muted line under the label.
    detail?: string
    icon?: IconName
    value: boolean
    onValueChange: (value: boolean) => void
    disabled?: boolean
    testID?: string
}

export function SwitchRow({ label, detail, icon, value, onValueChange, disabled, testID }: SwitchRowProps) {
    const theme = useTheme()
    return (
        <View style={ROW_STYLE}>
            {icon && <RowIcon name={icon} color={theme.foreground} />}
            <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="body" numberOfLines={1} style={LABEL}>
                    {label}
                </AppText>
                {detail ? (
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {detail}
                    </AppText>
                ) : null}
            </View>
            <Switch testID={testID} value={value} onValueChange={onValueChange} disabled={disabled} accessibilityLabel={detail ? `${label}, ${detail}` : label} />
        </View>
    )
}

type CheckRowProps = {
    label: string
    detail?: string
    icon?: IconName
    // Drawn after the label, a « Recommended » badge for one.
    badge?: ReactNode
    checked: boolean
    disabled?: boolean
    onPress: () => void
    testID?: string
}

// One answer of a single-choice list, the iOS Settings way: the chosen one carries the checkmark.
export function CheckRow({ label, detail, icon, badge, checked, disabled, onPress, testID }: CheckRowProps) {
    const theme = useTheme()
    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityLabel={detail ? `${label}, ${detail}` : label}
            accessibilityState={{ checked, disabled }}
            style={({ pressed }) => [ROW_STYLE, { alignItems: detail ? 'flex-start' : 'center', backgroundColor: pressed ? theme.muted : 'transparent', opacity: disabled ? 0.45 : 1 }]}
        >
            {icon && (
                <View style={{ paddingTop: detail ? 1 : 0 }}>
                    <RowIcon name={icon} color={theme.foreground} />
                </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}>
                    <AppText variant="body" style={[LABEL, { flexShrink: 1 }]}>
                        {label}
                    </AppText>
                    {badge}
                </View>
                {detail ? (
                    <AppText variant="footnote" tone="muted">
                        {detail}
                    </AppText>
                ) : null}
            </View>
            <View style={{ width: 20, alignItems: 'center', paddingTop: detail ? 3 : 0 }}>{checked && <Icon name="check" size={16} bold color={theme.foreground} />}</View>
        </Pressable>
    )
}
