import { editableText, queuedPreview, type QueuedMessage } from '@rerun/contracts'
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { useGlassStyle } from '@/components/ui/GlassButton'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon } from '@/components/ui/Icon'
import { MaskedView } from '@/components/ui/MaskedView'
import * as Haptics from '@/lib/haptics'
import { EASE_OUT, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing, withAlpha } from '@/theme/tokens'

import { GLASS_SHADOW, GLASS_TINT_ALPHA } from './glass'

const ROW_HEIGHT = 30
// Three rows whole and the fourth half under the fade, so the list visibly goes on.
const LIST_MAX_HEIGHT = ROW_HEIGHT * 3.5
const LIST_FADE = 28

// Borderless: the strip is glass already, a glass button on it would be glass on glass.
function StripButton({ symbol, label, disabled, onPress }: { symbol: 'arrow-up' | 'pencil' | 'x'; label: string; disabled: boolean; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            hitSlop={6}
            style={({ pressed }) => ({ width: 30, height: 30, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.5 : 1 })}
        >
            <Icon name={symbol} size={15} bold color={theme.mutedForeground} />
        </Pressable>
    )
}

function QueuedBadge({ label }: { label: string }) {
    const theme = useTheme()
    const accent = theme.brandText
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 1, borderRadius: radius.pill, borderWidth: 1, borderColor: withAlpha(accent, 0.3), backgroundColor: withAlpha(accent, 0.1) }}>
            <Icon name="clock" size={10} bold color={accent} />
            <AppText style={{ fontSize: 11, lineHeight: 15, color: accent }}>{label}</AppText>
        </View>
    )
}

// `editingId`: the message the composer holds to be rewritten. Its line keeps its place, and is left from the composer; no other can be opened meanwhile, which would drop its words.
type RowProps = { item: QueuedMessage; busy: boolean; pending: boolean; onSendNow: (id: string) => void; onRemove: (id: string) => void; editingId: string | null; onEdit: (id: string) => void }

// `handle` wraps what a finger holds to drag the row: its text, never its buttons.
function QueuedRow({ item, busy, pending, onSendNow, onRemove, editingId, onEdit, handle = text => text }: RowProps & { handle?: (text: ReactElement) => ReactElement }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.queued')
    const preview = queuedPreview(item.text)
    const editing = item.id === editingId
    return (
        <>
            {handle(
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: ROW_HEIGHT, paddingRight: editing ? spacing.sm : 0 }}>
                    <AppText variant="footnote" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                        {preview.text || t('attachmentsOnly')}
                    </AppText>
                    {preview.attachments.length > 0 && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                            <Icon name="paperclip" size={11} color={theme.mutedForeground} />
                            <AppText variant="caption" tone="muted">
                                {preview.attachments.length}
                            </AppText>
                        </View>
                    )}
                </View>
            )}
            {!editing && (
                <>
                    {!editingId && editableText(item.text) && <StripButton symbol="pencil" label={t('edit')} disabled={pending} onPress={() => onEdit(item.id)} />}
                    <StripButton symbol="arrow-up" label={busy ? t('sendNowStops') : t('sendNow')} disabled={pending} onPress={() => onSendNow(item.id)} />
                    <StripButton symbol="x" label={t('remove')} disabled={pending} onPress={() => onRemove(item.id)} />
                </>
            )}
        </>
    )
}

// A hairline between two rows that fades out on both sides, lighter than a full rule.
function Separator({ id }: { id: string }) {
    const theme = useTheme()
    return (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth }}>
            <Svg width="100%" height="100%">
                <Defs>
                    <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
                        <Stop offset={0} stopColor={theme.border} stopOpacity={0} />
                        <Stop offset={0.45} stopColor={theme.border} stopOpacity={1} />
                        <Stop offset={0.55} stopColor={theme.border} stopOpacity={1} />
                        <Stop offset={1} stopColor={theme.border} stopOpacity={0} />
                    </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={`url(#${id})`} />
            </Svg>
        </View>
    )
}

const SETTLE = { duration: MOTION.fast, easing: EASE_OUT }

type SortableRowProps = RowProps & { index: number; count: number; order: SharedValue<string[]>; lifted: string; onDragging: (dragging: boolean) => void; onDrop: (id: string, ids: string[]) => void; onStep: (id: string, by: -1 | 1) => void }

// A row held a moment, then dragged up or down to change the order they leave in: the others make
// room as it passes them, as the pinned grid of the home screen does, and the new order is handed
// back once it is dropped. A screen reader moves it with the actions of the row instead.
function SortableQueuedRow({ index, count, order, lifted, onDragging, onDrop, onStep, ...rowProps }: SortableRowProps) {
    const t = useTranslations('mobileChat.queued')
    const { id } = rowProps.item
    const dragging = useSharedValue(false)
    const y = useSharedValue(0)
    const start = useSharedValue(0)

    const pan = Gesture.Pan()
        .activateAfterLongPress(250)
        .enabled(!rowProps.pending)
        .onStart(() => {
            dragging.value = true
            start.value = order.value.indexOf(id) * ROW_HEIGHT
            y.value = start.value
            runOnJS(onDragging)(true)
            runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Medium)
        })
        .onUpdate(event => {
            y.value = Math.max(0, Math.min((count - 1) * ROW_HEIGHT, start.value + event.translationY))
            const target = Math.round(y.value / ROW_HEIGHT)
            const current = order.value.indexOf(id)
            if (target === current) return
            const next = [...order.value]
            next.splice(current, 1)
            next.splice(target, 0, id)
            order.set(next)
            runOnJS(Haptics.selectionAsync)()
        })
        .onFinalize(() => {
            if (!dragging.value) return
            dragging.value = false
            runOnJS(onDragging)(false)
            runOnJS(onDrop)(id, order.value)
        })

    // A transform, not `top`: Android hit-tests a row where its transform puts it, but leaves an animated
    // `top` where the layout first laid it, and the buttons of every row but the first stopped answering.
    // A row just queued is drawn before `order` knows it: its own index places it, or it would slide in from above.
    const style = useAnimatedStyle(() => {
        const at = order.value.indexOf(id)
        return {
            transform: [{ translateY: dragging.value ? y.value : withTiming((at === -1 ? index : at) * ROW_HEIGHT, SETTLE) }],
            zIndex: dragging.value ? 2 : 1,
            backgroundColor: withTiming(dragging.value ? lifted : 'transparent', SETTLE),
        }
    })

    const actions = [...(index > 0 ? [{ name: 'moveUp', label: t('moveUp') }] : []), ...(index < count - 1 ? [{ name: 'moveDown', label: t('moveDown') }] : [])]
    const onAction = (event: AccessibilityActionEvent) => {
        if (event.nativeEvent.actionName === 'moveUp') onStep(id, -1)
        if (event.nativeEvent.actionName === 'moveDown') onStep(id, 1)
    }

    return (
        <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.sm }, style]}>
            <QueuedRow
                {...rowProps}
                handle={text => (
                    <GestureDetector gesture={pan}>
                        <View style={{ flex: 1 }} accessible accessibilityHint={t('dragToReorder')} accessibilityActions={actions} onAccessibilityAction={onAction}>
                            {text}
                        </View>
                    </GestureDetector>
                )}
            />
        </Animated.View>
    )
}

function SortableQueue({ items, onMove, onDragging, ...rowProps }: Omit<RowProps, 'item'> & { items: QueuedMessage[]; onMove: (id: string, toId: string) => void; onDragging: (dragging: boolean) => void }) {
    const theme = useTheme()
    const order = useSharedValue(items.map(item => item.id))

    useEffect(() => {
        order.value = items.map(item => item.id)
    }, [items, order])

    const moveTo = (id: string, at: number) => {
        const toId = items[at]?.id
        if (toId && toId !== id) onMove(id, toId)
    }
    const onDrop = (id: string, ids: string[]) => moveTo(id, ids.indexOf(id))
    const onStep = (id: string, by: -1 | 1) => moveTo(id, items.findIndex(item => item.id === id) + by)

    return (
        <View style={{ height: ROW_HEIGHT * items.length }}>
            {items.slice(1).map((item, index) => (
                <View key={item.id} pointerEvents="none" style={{ position: 'absolute', top: (index + 1) * ROW_HEIGHT, left: 0, right: 0 }}>
                    <Separator id={`queued-separator-${index + 1}`} />
                </View>
            ))}
            {items.map((item, index) => (
                <SortableQueuedRow key={item.id} item={item} index={index} count={items.length} order={order} lifted={withAlpha(theme.card, 0.9)} onDragging={onDragging} onDrop={onDrop} onStep={onStep} {...rowProps} />
            ))}
        </View>
    )
}

// The list past its max height scrolls, faded at the edge it can still scroll towards. A mask
// rather than EdgeFade: the strip is glass, there is no solid colour to fade into.
function FadingList({ scrollEnabled, children }: { scrollEnabled: boolean; children: ReactNode }) {
    const [viewport, setViewport] = useState(0)
    const [content, setContent] = useState(0)
    const [offset, setOffset] = useState(0)
    const scrolls = content > viewport + 1
    const fadeTop = scrolls && offset > 1
    const fadeBottom = scrolls && offset + viewport < content - 1
    const fade = viewport > 0 ? Math.min(LIST_FADE / viewport, 0.5) : 0
    const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => setOffset(event.nativeEvent.contentOffset.y)
    const onLayout = (event: LayoutChangeEvent) => setViewport(event.nativeEvent.layout.height)
    const list = (
        <ScrollView style={{ maxHeight: LIST_MAX_HEIGHT }} keyboardShouldPersistTaps="handled" onLayout={onLayout} onContentSizeChange={(_width, height) => setContent(height)} onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} nestedScrollEnabled scrollEnabled={scrollEnabled}>
            {children}
        </ScrollView>
    )
    if (!scrolls) return list
    return (
        <MaskedView
            maskElement={
                <Svg width="100%" height="100%">
                    <Defs>
                        <LinearGradient id="queued-list-fade" x1="0" y1="0" x2="0" y2="1">
                            <Stop offset={0} stopColor="#000" stopOpacity={fadeTop ? 0 : 1} />
                            <Stop offset={fade} stopColor="#000" stopOpacity={1} />
                            <Stop offset={1 - fade} stopColor="#000" stopOpacity={1} />
                            <Stop offset={1} stopColor="#000" stopOpacity={fadeBottom ? 0 : 1} />
                        </LinearGradient>
                    </Defs>
                    <Rect width="100%" height="100%" fill="url(#queued-list-fade)" />
                </Svg>
            }
        >
            {list}
        </MaskedView>
    )
}

/**
 * The web's `QueuedMessagePill`: the messages waiting behind the run in flight, on a strip over the
 * composer. They leave on their own, one per run, in order; « Send now » stops the run and sends that
 * one, ✕ drops it, the pencil opens it in the composer. One message keeps the single line; more get a header and a row each, held then
 * dragged to change their order.
 */
export function QueuedMessagePill({ items, busy, pending, onSendNow, onRemove, onMove, onClear, editingId, onEdit }: Omit<RowProps, 'item'> & { items: QueuedMessage[]; onMove: (id: string, toId: string) => void; onClear: () => void }) {
    const theme = useTheme()
    const glass = useGlassStyle()
    const t = useTranslations('mobileChat.queued')
    const [dragging, setDragging] = useState(false)
    const rowProps = { busy, pending, onSendNow, onRemove, editingId, onEdit }
    const surface = { paddingLeft: spacing.md, paddingRight: spacing.xs, paddingVertical: 4, borderRadius: radius.lg, borderCurve: 'continuous' as const, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, boxShadow: GLASS_SHADOW[theme.scheme] }
    const first = items[0]
    if (!first) return null

    if (items.length === 1) {
        return (
            <GlassSurface key={theme.scheme} colorScheme={theme.scheme} glassEffectStyle={glass} tintColor={withAlpha(theme.card, GLASS_TINT_ALPHA)} style={{ ...surface, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <QueuedBadge label={t('badge')} />
                <QueuedRow item={first} {...rowProps} />
            </GlassSurface>
        )
    }

    return (
        <GlassSurface key={theme.scheme} colorScheme={theme.scheme} glassEffectStyle={glass} tintColor={withAlpha(theme.card, GLASS_TINT_ALPHA)} style={surface}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: ROW_HEIGHT }}>
                <QueuedBadge label={t('badgeCount', { count: items.length })} />
                <AppText variant="footnote" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                    {t(first.id === editingId ? 'held' : 'order')}
                </AppText>
                <Pressable onPress={onClear} disabled={pending} accessibilityRole="button" accessibilityLabel={t('clearLabel')} accessibilityState={{ disabled: pending }} hitSlop={6} style={({ pressed }) => ({ paddingHorizontal: spacing.sm, height: ROW_HEIGHT, justifyContent: 'center', opacity: pending ? 0.4 : pressed ? 0.5 : 1 })}>
                    <AppText variant="footnote" tone="muted">
                        {t('clear')}
                    </AppText>
                </Pressable>
            </View>
            <FadingList scrollEnabled={!dragging}>
                <SortableQueue items={items} onMove={onMove} onDragging={setDragging} {...rowProps} />
            </FadingList>
        </GlassSurface>
    )
}
