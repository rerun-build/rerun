import type { BrainPageType } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, View, type ScrollViewProps } from 'react-native'
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { PAGE_TYPE_ICON } from '@/components/brain/brain-model'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GLASS_BUTTON_SIZE, GlassButton } from '@/components/ui/GlassButton'
import { Icon, type IconName } from '@/components/ui/Icon'
import { READING_SIGN } from '@/lib/reading-direction'
import { useTheme } from '@/theme/theme'
import { spacing, withAlpha } from '@/theme/tokens'

// The measures every screen of the Brain shares, like Notion's on iOS.
export const BRAIN = { gutter: 20, row: 40, indent: 18, propLabel: 112 } as const

const brainHeaderHeight = (top: number) => top + spacing.xs + GLASS_BUTTON_SIZE + spacing.md

// The floating header: back, then a title (or the tabs), then the screen's own buttons.
export function BrainHeader({ title, center, onBack, trailing }: { title?: string; center?: ReactNode; onBack?: () => void; trailing?: ReactNode }) {
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets({ clearWindowControls: true })
    const t = useTranslations('mobileCommon.actions')
    return (
        <>
            <EdgeFade edge="top" height={brainHeaderHeight(insets.top) + spacing.md} />
            <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + spacing.xs, left: BRAIN.gutter + pane.left, right: BRAIN.gutter + pane.right, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                {onBack && <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} />}
                <View style={{ flex: 1, minWidth: 0 }}>
                    {center ?? (
                        <AppText variant="headline" numberOfLines={1} style={{ textAlign: 'center' }}>
                            {title ?? ''}
                        </AppText>
                    )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: onBack && !center ? GLASS_BUTTON_SIZE : undefined, justifyContent: 'flex-end' }}>{trailing}</View>
            </View>
        </>
    )
}

// The scroll under the floating header, with room for what floats at the bottom.
export function BrainScroll({ children, bottom = 0, ...props }: ScrollViewProps & { bottom?: number }) {
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets()
    return (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: brainHeaderHeight(insets.top), paddingBottom: insets.bottom + spacing.xl + bottom, paddingLeft: pane.left, paddingRight: pane.right }} {...props}>
            {children}
        </ScrollView>
    )
}

export function LargeTitle({ title, icon }: { title: string; icon?: IconName }) {
    const theme = useTheme()
    return (
        <View style={{ paddingHorizontal: BRAIN.gutter, gap: spacing.md, paddingBottom: spacing.sm }}>
            {icon && <Icon name={icon} size={30} color={theme.mutedForeground} />}
            <AppText variant="largeTitle">{title}</AppText>
        </View>
    )
}

export function BrainSectionHeader({ title, onAdd, addLabel }: { title: string; onAdd?: () => void; addLabel?: string }) {
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: BRAIN.gutter, paddingTop: spacing.xl, paddingBottom: spacing.xs }}>
            <AppText variant="footnote" tone="muted" medium style={{ flex: 1 }}>
                {title}
            </AppText>
            {onAdd && (
                <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel={addLabel} hitSlop={8}>
                    <Icon name="plus" size={17} color={theme.mutedForeground} />
                </Pressable>
            )}
        </View>
    )
}

type TreeRowProps = {
    depth?: number
    icon?: IconName
    leading?: ReactNode
    title: string
    faint?: boolean
    open?: boolean
    expandable?: boolean
    trailing?: ReactNode
    // A page not open to the whole workspace: a lock at the end, and screen readers say so after the title.
    restricted?: boolean
    onPress?: () => void
    onToggle?: () => void
}

// A row of the tree, like Notion's: the disclosure chevron in its own column, the icon, the title.
export function TreeRow({ depth = 0, icon, leading, title, faint, open, expandable, trailing, restricted, onPress, onToggle }: TreeRowProps) {
    const theme = useTheme()
    const t = useTranslations('mobileBrain')
    return (
        // Android keeps an accessibility value set to undefined: the row is mounted again when the page opens up.
        <Pressable key={restricted ? 'restricted' : 'open'} onPress={onPress ?? onToggle} accessibilityRole="button" accessibilityLabel={title} accessibilityValue={restricted ? { text: t('page.access.restricted') } : undefined} accessibilityState={expandable ? { expanded: !!open } : undefined} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: BRAIN.row, paddingStart: BRAIN.gutter - 6 + depth * BRAIN.indent, paddingEnd: BRAIN.gutter, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <Pressable onPress={expandable ? onToggle : onPress} disabled={!expandable} accessibilityLabel={expandable ? (open ? t('fold') : t('unfold')) : undefined} hitSlop={6} style={{ width: 24, alignItems: 'center' }}>
                {expandable && <Icon name="chevron-right" size={13} color={theme.mutedForeground} style={{ transform: [{ rotate: open ? `${90 * READING_SIGN}deg` : '0deg' }] }} />}
            </Pressable>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: spacing.sm, paddingStart: 2 }}>
                {leading ?? (icon && <Icon name={icon} size={18} color={theme.mutedForeground} />)}
                <AppText variant="body" numberOfLines={1} tone={faint ? 'muted' : 'default'} style={{ flex: 1 }}>
                    {title}
                </AppText>
                {restricted && <Icon name="lock" size={13} color={theme.mutedForeground} />}
                {trailing}
            </View>
        </Pressable>
    )
}

export function RowCount({ count }: { count: number }) {
    return (
        <AppText variant="footnote" tone="muted" style={{ fontVariant: ['tabular-nums'], opacity: 0.7 }}>
            {count}
        </AppText>
    )
}

export function PageIcon({ type, size = 18 }: { type: BrainPageType; size?: number }) {
    const theme = useTheme()
    return <Icon name={PAGE_TYPE_ICON[type]} size={size} color={theme.mutedForeground} />
}

// A property of a page: its icon and label in a fixed column, its value beside.
export function PropRow({ icon, label, children, onPress }: { icon: IconName; label: string; children: ReactNode; onPress?: () => void }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', minHeight: 36, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ width: BRAIN.propLabel, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: 1 }}>
                <Icon name={icon} size={15} color={theme.mutedForeground} />
                <AppText variant="callout" tone="muted" numberOfLines={1}>
                    {label}
                </AppText>
            </View>
            <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>{children}</View>
        </Pressable>
    )
}

export function Chip({ label, tone = 'muted', onPress }: { label: string; tone?: 'muted' | 'warning'; onPress?: () => void }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} disabled={!onPress} style={{ height: 26, justifyContent: 'center', borderRadius: 13, paddingHorizontal: 10, backgroundColor: tone === 'warning' ? withAlpha(theme.warning, 0.12) : theme.muted }}>
            <AppText variant="footnote" numberOfLines={1} style={tone === 'warning' ? { color: theme.warning } : undefined}>
                {label}
            </AppText>
        </Pressable>
    )
}

export function EmptyState({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
    const theme = useTheme()
    return (
        <View style={{ alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xxl, paddingTop: spacing.xxl }}>
            <Icon name={icon} size={32} color={theme.mutedForeground} />
            <AppText variant="headline" style={{ textAlign: 'center' }}>
                {title}
            </AppText>
            {body && (
                <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                    {body}
                </AppText>
            )}
            {children}
        </View>
    )
}

// What floats at the bottom of a screen (the search, the editor's bar), lifted with the keyboard.
export function KeyboardDock({ children, gap = spacing.xs }: { children: ReactNode; gap?: number }) {
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets()
    const keyboard = useAnimatedKeyboard()
    const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -Math.max(0, keyboard.height.value - insets.bottom + gap) }] }))
    return <Animated.View style={[{ position: 'absolute', left: BRAIN.gutter + pane.left, right: BRAIN.gutter + pane.right, bottom: insets.bottom + gap }, lift]}>{children}</Animated.View>
}
