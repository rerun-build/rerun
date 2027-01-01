import { Animated, StyleSheet, View } from 'react-native'

import { useLoop } from './useLoop'

// The web's `ShaderBand` in its deep colours, for a strip up to 48 points tall. The app has no shader: these
// are two frames of that one, a back and a see-through front, drifting across each other. Two pictures moved
// by their transform cost the scroll nothing, however many strips are on screen.
const BACK = require('../../../assets/images/grain/brand-back.webp') as number
const FRONT = require('../../../assets/images/grain/brand-front.webp') as number

const PICTURE = { width: 640, height: 48 }
const ROOM = 280
const BACK_MS = 26_000
const FRONT_MS = 17_000
const FRONT_OPACITY = 0.4

// There and back, so the picture never jumps to its start.
const LEAVES = { inputRange: [0, 0.5, 1], outputRange: [0, -ROOM, 0] }
const COMES = { inputRange: [0, 0.5, 1], outputRange: [-ROOM, 0, -ROOM] }

export function BrandGrain({ phase = 0, radius }: { phase?: number; radius: number }) {
    const back = useLoop(BACK_MS, phase)
    const front = useLoop(FRONT_MS, (phase * 3) % 1)
    return (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#3220c8' }]}>
            <Animated.Image source={BACK} style={[styles.picture, { transform: [{ translateX: back.interpolate(LEAVES) }] }]} />
            <Animated.Image source={FRONT} style={[styles.picture, { opacity: FRONT_OPACITY, transform: [{ translateX: front.interpolate(COMES) }] }]} />
        </View>
    )
}

const styles = StyleSheet.create({ picture: { position: 'absolute', top: 0, left: 0, ...PICTURE } })
