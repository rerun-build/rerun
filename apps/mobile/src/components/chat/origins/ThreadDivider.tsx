import { useEffect, useId, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { RIGHT_TO_LEFT } from '@/lib/reading-direction'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

const WAVELENGTH = 12
const AMPLITUDE = 2
const WAVE_HEIGHT = AMPLITUDE * 2 + 2

function wavePath(width: number): string {
    const middle = WAVE_HEIGHT / 2
    let path = `M0 ${middle}`
    for (let x = 0; x < width; x += WAVELENGTH) path += ` Q ${x + WAVELENGTH / 4} ${middle - AMPLITUDE * 2} ${x + WAVELENGTH / 2} ${middle} T ${x + WAVELENGTH} ${middle}`
    return path
}

// The web's `ThreadDividerLine` (packages/ui/src/chat/ThreadDividerLine.tsx): a wave fading toward
// the edge on each side of the label. While the run it marks is still going, both halves flow toward
// the label.
function WaveLine({ side, flowing }: { side: 'left' | 'right'; flowing: boolean }) {
    const theme = useTheme()
    const gradientId = `wave${useId().replace(/[^a-zA-Z0-9]/g, '')}`
    const [width, setWidth] = useState(0)
    const shift = useSharedValue(0)
    useEffect(() => {
        if (!flowing) {
            cancelAnimation(shift)
            shift.value = 0
            return
        }
        shift.value = withRepeat(withTiming(side === 'left' ? WAVELENGTH : -WAVELENGTH, { duration: 1400, easing: Easing.linear }), -1, false)
        return () => cancelAnimation(shift)
    }, [flowing, shift, side])
    const flow = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value - WAVELENGTH }] }))
    const drawn = width + WAVELENGTH * 2
    return (
        <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ direction: 'ltr', flex: 1, minWidth: spacing.lg, height: WAVE_HEIGHT, overflow: 'hidden' }}>
            {width > 0 && (
                <Animated.View style={[{ width: drawn, height: WAVE_HEIGHT }, flow]}>
                    <Svg width={drawn} height={WAVE_HEIGHT}>
                        <Defs>
                            <LinearGradient id={gradientId} x1={0} y1={0} x2={drawn} y2={0} gradientUnits="userSpaceOnUse">
                                <Stop offset={0} stopColor={theme.border} stopOpacity={side === 'left' ? 0 : 1} />
                                <Stop offset={side === 'left' ? 0.7 : 0.3} stopColor={theme.border} stopOpacity={1} />
                                <Stop offset={1} stopColor={theme.border} stopOpacity={side === 'left' ? 1 : 0} />
                            </LinearGradient>
                        </Defs>
                        <Path d={wavePath(drawn)} fill="none" stroke={`url(#${gradientId})`} strokeWidth={1} />
                    </Svg>
                </Animated.View>
            )}
        </View>
    )
}

// What the divider reads, in the web's order: what happened, then names and links one dot apart.
// `shrink`: what gives way on a narrow screen, cut short rather than pushing the rest out. A name
// does unless told otherwise, a text or a link does not.
// `lines`: how many a text may take before it is cut.
export type DividerPiece = { kind: 'text'; text: ReactNode; shrink?: boolean; lines?: number } | { kind: 'name'; text: string; shrink?: boolean } | { kind: 'link'; text: string; onPress: () => void; shrink?: boolean }

// A longer name cut short keeps this much; one that fits in it stays whole, at its own width.
const NAME_MIN_WIDTH = 64
const SHORT_NAME_CHARS = 8

const givesWay = (piece: DividerPiece) => (piece.shrink ?? piece.kind === 'name') && !(typeof piece.text === 'string' && piece.text.length <= SHORT_NAME_CHARS)

const blankBeside = (lines: { x: number }[]) => (lines.length > 1 ? Math.max(0, Math.min(...lines.map(line => line.x))) : 0)

// `onToggle`: the label folds what it sums up, under a chevron, like the web's folded routine checks.
// `tint` colours the whole label, a failure in the destructive tone.
export function ThreadDivider({ symbol, symbolTint, flowing = false, pieces, accessory, tint, expanded, onToggle }: { symbol: IconName; symbolTint?: string; flowing?: boolean; pieces: DividerPiece[]; accessory?: ReactNode; tint?: string; expanded?: boolean; onToggle?: () => void }) {
    const theme = useTheme()
    // A centred text of several lines keeps the whole width, blank on both sides: what stands before it
    // moves over that blank, against its longest line.
    const [blank, setBlank] = useState(0)
    const label = (
        <>
            <View style={{ transform: [{ translateX: RIGHT_TO_LEFT ? -blank : blank }] }}>{accessory ?? <Icon name={symbol} size={13} color={symbolTint ?? tint ?? theme.mutedForeground} />}</View>
            {pieces.map((piece, i) => {
                const shrinks = givesWay(piece)
                const lines = piece.kind === 'text' ? (piece.lines ?? 1) : 1
                return (
                    <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: shrinks ? 1 : 0, minWidth: shrinks ? NAME_MIN_WIDTH : undefined }}>
                        {i > 0 && (
                            <AppText variant="caption" tone="muted" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={tint ? { color: tint } : undefined}>
                                ·
                            </AppText>
                        )}
                        {piece.kind === 'link' ? (
                            <Pressable onPress={piece.onPress} accessibilityRole="button" hitSlop={10} style={{ flexShrink: shrinks ? 1 : 0 }}>
                                {({ pressed }) => (
                                    <AppText variant="caption" tone="muted" numberOfLines={1} style={{ textDecorationLine: 'underline', opacity: pressed ? 0.5 : 1 }}>
                                        {piece.text}
                                    </AppText>
                                )}
                            </Pressable>
                        ) : (
                            <AppText variant="caption" tone={piece.kind === 'name' ? 'default' : 'muted'} numberOfLines={lines} onTextLayout={lines > 1 ? event => setBlank(blankBeside(event.nativeEvent.lines)) : undefined} style={{ fontFamily: piece.kind === 'name' ? fonts.medium : undefined, textAlign: lines > 1 ? 'center' : undefined, flexShrink: shrinks ? 1 : 0, ...(tint ? { color: tint } : {}) }}>
                                {piece.text}
                            </AppText>
                        )}
                    </View>
                )
            })}
            {onToggle && <Icon name="chevron-down" size={10} bold color={tint ?? theme.mutedForeground} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />}
        </>
    )
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
            <WaveLine side={RIGHT_TO_LEFT ? 'right' : 'left'} flowing={flowing} />
            {onToggle ? (
                <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: expanded === true }} hitSlop={8} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, opacity: pressed ? 0.5 : 1 })}>
                    {label}
                </Pressable>
            ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>{label}</View>
            )}
            <WaveLine side={RIGHT_TO_LEFT ? 'left' : 'right'} flowing={flowing} />
        </View>
    )
}
