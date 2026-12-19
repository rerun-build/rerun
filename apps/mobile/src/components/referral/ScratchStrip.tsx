import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { FadeOut } from 'react-native-reanimated'
import Svg, { Defs, G, Mask, Path, Rect, Text as SvgText } from 'react-native-svg'

import type { Point } from '@/components/buddy/geometry'
import { useTheme } from '@/theme/theme'
import { MOTION } from '@/theme/motion'
import { fonts } from '@/theme/tokens'

import { SCRATCH_BRUSH, SCRATCH_REVEAL_AT, scratchedShare, strokePath } from './scratch'

// How many points of the finger between two reads of what is cleared.
const READ_EVERY = 6

type ScratchStripProps = {
    label: string
    revealLabel: string
    height: number
    corner: number
    revealed: boolean
    onReveal: () => void
    // The finger is on the layer: the sheet and its scroll stay still meanwhile.
    onScratching: (scratching: boolean) => void
    children: ReactNode
}

// A layer in the theme's grey over what it hides, its words painted in it so they scratch away too.
// Past 45 % cleared, the rest fades and `onReveal` fires; VoiceOver's activate reveals at once.
export function ScratchStrip({ label, revealLabel, height, corner, revealed, onReveal, onScratching, children }: ScratchStripProps) {
    const theme = useTheme()
    const [width, setWidth] = useState(0)
    const [strokes, setStrokes] = useState<Point[][]>([])
    // The finger left the layer: what it cleared is read in full once more.
    const [lifted, setLifted] = useState(false)
    const done = useRef(revealed)

    // Read after the strokes are drawn, never inside a state update: `onReveal` moves the sheet's state.
    useEffect(() => {
        const points = strokes.reduce((sum, stroke) => sum + stroke.length, 0)
        if (done.current || points === 0 || (!lifted && points % READ_EVERY !== 0)) return
        if (scratchedShare(strokes, width, height) < SCRATCH_REVEAL_AT) return
        done.current = true
        onReveal()
    }, [strokes, lifted, width, height, onReveal])

    const pan = Gesture.Pan()
        .runOnJS(true)
        .minDistance(0)
        .onBegin(event => {
            onScratching(true)
            setLifted(false)
            setStrokes(current => [...current, [{ x: event.x, y: event.y }]])
        })
        .onUpdate(event => {
            setStrokes(current => [...current.slice(0, -1), [...(current[current.length - 1] ?? []), { x: event.x, y: event.y }]])
        })
        .onFinalize(() => {
            onScratching(false)
            setLifted(true)
        })

    return (
        <View onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)} style={{ height, borderRadius: corner, borderCurve: 'continuous', overflow: 'hidden' }}>
            {children}
            {!revealed && width > 0 && (
                <Animated.View
                    exiting={FadeOut.duration(MOTION.base)}
                    style={{ position: 'absolute', inset: 0 }}
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel={revealLabel}
                    accessibilityActions={[{ name: 'activate' }]}
                    onAccessibilityAction={() => {
                        done.current = true
                        onReveal()
                    }}
                >
                    <GestureDetector gesture={pan}>
                        <View style={{ flex: 1 }}>
                            <Svg width={width} height={height}>
                                <Defs>
                                    <Mask id="scratched" maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
                                        <Rect x={0} y={0} width={width} height={height} fill="#ffffff" />
                                        {strokes.map((stroke, index) => (
                                            <Path key={index} d={strokePath(stroke)} stroke="#000000" strokeWidth={SCRATCH_BRUSH} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                                        ))}
                                    </Mask>
                                </Defs>
                                <G mask="url(#scratched)">
                                    <Rect x={0} y={0} width={width} height={height} fill={theme.muted} />
                                    <SvgText x={width / 2} y={height / 2 + 6} fontSize={17} fontFamily={fonts.regular} fill={theme.mutedForeground} textAnchor="middle">
                                        {label}
                                    </SvgText>
                                </G>
                            </Svg>
                        </View>
                    </GestureDetector>
                </Animated.View>
            )}
        </View>
    )
}
