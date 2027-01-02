import type { CoworkerState, ThreadActivity } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { LayoutAnimationConfig, useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { StateChip, useStateLabel } from '@/components/home/StateChip'
import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { LiveActivity, useLivePhase } from '@/components/ui/LiveActivity'
import { SwipeAction } from '@/components/ui/SwipeAction'
import { RIGHT_TO_LEFT } from '@/lib/reading-direction'
import { useTimeAgo } from '@/lib/time'
import type { Coworker } from '@/types/coworker'
import { EASE_OUT, FADE_IN, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { brand, spacing, withAlpha } from '@/theme/tokens'

export const AVATAR = 48
// The Home's side margin, its row title and the line under it, at Apple's default Headline and Subheadline sizes.
export const HOME_GUTTER = 20
export const ROW_TITLE = { fontSize: 17, lineHeight: 22 } as const
export const ROW_LINE = { fontSize: 15, lineHeight: 20 } as const
export const ROW_PADDING = 17
export const ROW_LINE_GAP = 4
// At the default text size: the padding around a name line, the gap and the status line under it.
export const COWORKER_ROW_HEIGHT = 2 * ROW_PADDING + ROW_TITLE.lineHeight + ROW_LINE_GAP + ROW_LINE.lineHeight

// The tool a coworker works with hangs past its face: it stands back a little so that the tool never covers the line.
const FACE_AT_WORK = 0.86

export type PinControl = { pinned: boolean; onToggle: () => void }

type CoworkerRowProps = {
    coworker: Coworker
    // Where it stands, said by the chip at the start of the line; `count`: its results nobody opened yet.
    state: CoworkerState
    count: number
    // What it is about, after the chip: never the state again.
    line: string
    // What it does right now, in place of the line; left out while nobody knows.
    activity?: ThreadActivity
    minutesAgo: number | null
    // The conversation open beside the list, on a wide window.
    selected?: boolean
    onPress: () => void
    // The finger lands before the tap ends: enough of a head start to read the conversation. Held
    // back a few frames so a scroll or a pin swipe starting on the row does not read anything.
    onPressIn?: () => void
    // A swipe to the left pins the row to the top of the list, or unpins it.
    pin?: PinControl
}

export function PinSwipe({ pin, children }: { pin: PinControl; children: ReactNode }) {
    const t = useTranslations('mobileHome')
    return (
        <SwipeAction label={pin.pinned ? t('row.unpin') : t('row.pin')} icon={pin.pinned ? 'pin-off' : 'pin'} color={brand.base} onAction={pin.onToggle}>
            {children}
        </SwipeAction>
    )
}

type CoworkerRowContentProps = Pick<CoworkerRowProps, 'coworker' | 'state' | 'count' | 'line' | 'activity' | 'minutesAgo'> & {
    // What the row is named by when it is not the coworker: a conversation of it.
    title?: string
}

export function CoworkerRowContent({ coworker, title = coworker.name, state, count, line, activity, minutesAgo }: CoworkerRowContentProps) {
    const theme = useTheme()
    const timeAgo = useTimeAgo()
    const phase = useLivePhase(coworker.id, !!activity)
    const live = activity && phase !== null ? { activity, phase } : null
    const scale = live ? FACE_AT_WORK : 1
    const stance = useAnimatedStyle(() => ({ transform: [{ scale: withTiming(scale, { duration: MOTION.base, easing: EASE_OUT }) }] }))
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingVertical: ROW_PADDING, paddingHorizontal: HOME_GUTTER }}>
            <Animated.View style={[{ transformOrigin: RIGHT_TO_LEFT ? 'right' : 'left' }, stance]}>
                <CoworkerFace coworker={coworker} size={AVATAR} act={live?.activity.act} phase={live?.phase} />
            </Animated.View>
            <View style={{ flex: 1, gap: ROW_LINE_GAP }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
                    <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.4} style={[ROW_TITLE, { flex: 1 }]}>
                        {title}
                    </AppText>
                    {minutesAgo !== null && (
                        <AppText variant="callout" maxFontSizeMultiplier={1.4} style={{ color: withAlpha(theme.mutedForeground, 0.6) }}>
                            {timeAgo(minutesAgo)}
                        </AppText>
                    )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <StateChip state={state} count={count} agentId={coworker.id} />
                    <View style={{ flex: 1 }}>
                        <LayoutAnimationConfig skipEntering>
                            {live ? (
                                <LiveActivity activity={live.activity} phase={live.phase} variant="callout" maxFontSizeMultiplier={1.4} style={ROW_LINE} />
                            ) : (
                                <Animated.View key="line" entering={FADE_IN}>
                                    <AppText variant="callout" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.4} style={ROW_LINE}>
                                        {line || '\u00a0'}
                                    </AppText>
                                </Animated.View>
                            )}
                        </LayoutAnimationConfig>
                    </View>
                </View>
            </View>
        </View>
    )
}

export function CoworkerRow({ coworker, state, count, line, activity, minutesAgo, selected = false, onPress, onPressIn, pin }: CoworkerRowProps) {
    const theme = useTheme()
    const t = useTranslations('mobileHome')
    const stateLabel = useStateLabel(state, count)
    const doing = state === 'working' ? activity : undefined
    const about = doing?.label ?? line
    const row = (
        <Pressable
            onPress={onPress}
            onPressIn={onPressIn}
            unstable_pressDelay={80}
            accessibilityRole="button"
            accessibilityLabel={about ? t('row.label', { name: coworker.name, line: about }) : coworker.name}
            accessibilityValue={stateLabel ? { text: stateLabel } : undefined}
            accessibilityHint={t('row.opensConversation')}
            accessibilityActions={pin ? [{ name: 'togglePin', label: pin.pinned ? t('row.unpin') : t('row.pinToTop') }] : undefined}
            onAccessibilityAction={event => event.nativeEvent.actionName === 'togglePin' && pin?.onToggle()}
            // Opaque under the content: the pin action waits behind the row.
            style={selected ? { backgroundColor: theme.muted } : pin ? { backgroundColor: theme.background } : undefined}
            accessibilityState={{ selected }}
        >
            {({ pressed }) => (
                <View style={{ opacity: pressed ? 0.6 : 1 }}>
                    <CoworkerRowContent coworker={coworker} state={state} count={count} line={line} activity={doing} minutesAgo={minutesAgo} />
                </View>
            )}
        </Pressable>
    )
    return pin ? <PinSwipe pin={pin}>{row}</PinSwipe> : row
}
