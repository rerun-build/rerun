import { StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { useTheme } from '@/theme/theme'

// The background fading in at a screen edge, so content scrolling under a floating bar dissolves
// instead of being cut. `solid` keeps that much of it fully opaque from the edge, for a bar that hides
// what passes under it instead of letting it show through. `height` is how far it reaches from its
// edge: its width at the left or the right one.
// `color`: the surface it fades into, the page's background unless the page has another.
export function EdgeFade({ edge, height, solid, color }: { edge: 'top' | 'bottom' | 'left' | 'right'; height: number; solid?: number; color?: string }) {
    const theme = useTheme()
    const id = `fade-${edge}`
    const stops: [offset: number, opacity: number][] = solid
        ? [
              [0, 1],
              [Math.min(solid / height, 1), 1],
              [1, 0],
          ]
        : [
              [0, 1],
              [0.55, 0.85],
              [1, 0],
          ]
    const vertical = edge === 'top' || edge === 'bottom'
    const place = { top: { bottom: undefined, height }, bottom: { top: undefined, height }, left: { right: undefined, width: height }, right: { left: undefined, width: height } }[edge]
    const from = edge === 'top' || edge === 'left' ? '0' : '1'
    const to = from === '0' ? '1' : '0'
    return (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, place]}>
            <Svg width="100%" height="100%">
                <Defs>
                    <LinearGradient id={id} x1={vertical ? '0' : from} y1={vertical ? from : '0'} x2={vertical ? '0' : to} y2={vertical ? to : '0'}>
                        {stops.map(([offset, opacity]) => (
                            <Stop key={`${offset}-${opacity}`} offset={offset} stopColor={color ?? theme.background} stopOpacity={opacity} />
                        ))}
                    </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={`url(#${id})`} />
            </Svg>
        </View>
    )
}
