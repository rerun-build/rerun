import { useEffect, useMemo } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'

import { useTheme } from '@/theme/theme'
import { brand } from '@/theme/tokens'

const PIECES = 40
const FLIGHT_MS = 1400
const FADE_FROM = (FLIGHT_MS - 600) / FLIGHT_MS
const GRAVITY = 900
const SPREAD = (70 * Math.PI) / 180

// The same burst always throws the same handful: drawn from its number, not from Math.random.
function seeded(seed: number) {
    let value = (seed % 2147483646) + 1
    return () => {
        value = (value * 16807) % 2147483647
        return (value - 1) / 2147483646
    }
}

type Piece = { vx: number; vy: number; spin: number; width: number; height: number; color: string }

// A burst thrown up from where it sits, once per `burst`, falling back under its own weight. Cut by
// Reduce motion.
export function Confetti({ burst }: { burst: number }) {
    const theme = useTheme()
    const reducedMotion = useReducedMotion()
    const clock = useSharedValue(1)
    const pieces = useMemo<Piece[]>(() => {
        const colors = [brand.base, brand.soft, theme.success, theme.warning, theme.info, theme.attention]
        const random = seeded(burst)
        return Array.from({ length: PIECES }, (_, index) => {
            const angle = (random() * 2 - 1) * SPREAD
            const speed = 260 + random() * 260
            const wide = index % 2 === 0
            return { vx: Math.sin(angle) * speed, vy: -Math.cos(angle) * speed, spin: (random() * 2 - 1) * 360, width: wide ? 10 : 5, height: wide ? 6 : 9, color: colors[index % colors.length] }
        })
    }, [burst, theme])

    useEffect(() => {
        if (!burst || reducedMotion) return
        clock.value = 0
        clock.value = withTiming(1, { duration: FLIGHT_MS, easing: Easing.linear })
    }, [burst, reducedMotion, clock])

    if (!burst || reducedMotion) return null
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: '50%', top: '50%', width: 0, height: 0, overflow: 'visible' }}>
            {pieces.map((piece, index) => (
                <ConfettiPiece key={`${burst}-${index}`} piece={piece} clock={clock} />
            ))}
        </View>
    )
}

function ConfettiPiece({ piece, clock }: { piece: Piece; clock: SharedValue<number> }) {
    const style = useAnimatedStyle(() => {
        const seconds = (clock.value * FLIGHT_MS) / 1000
        const fade = clock.value < FADE_FROM ? 1 : 1 - (clock.value - FADE_FROM) / (1 - FADE_FROM)
        return {
            opacity: clock.value >= 1 ? 0 : fade,
            transform: [{ translateX: piece.vx * seconds }, { translateY: piece.vy * seconds + 0.5 * GRAVITY * seconds * seconds }, { rotate: `${piece.spin * seconds}deg` }],
        }
    })
    return <Animated.View style={[{ position: 'absolute', left: -piece.width / 2, top: -piece.height / 2, width: piece.width, height: piece.height, borderRadius: 1.5, backgroundColor: piece.color }, style]} />
}
