import { COWORKER_TOOL_BOX, COWORKER_TOOL_RING, COWORKER_TOOLS, isToolGesture, type CoworkerAct, type CoworkerToolLayer } from '@rerun/contracts'
import { I18nManager, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'

import { Icon } from '@/components/ui/Icon'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'

import { DOTS, TOOL_TRACKS, useTrack, type Track } from './acting'

// A native Svg draws nothing past its bounds: each picture gets this many units of room around its box.
const ROOM = 2
const SPAN = COWORKER_TOOL_BOX + ROOM * 2

function Layer({ layer, track, side, phase }: { layer: CoworkerToolLayer; track: Track | undefined; side: number; phase: number }) {
    const unit = side / COWORKER_TOOL_BOX
    const played = useTrack(track, side, { phase })
    const [x, y] = layer.origin
    return (
        <Animated.View style={[{ position: 'absolute', left: -ROOM * unit, top: -ROOM * unit, width: SPAN * unit, height: SPAN * unit, transformOrigin: [(x + ROOM) * unit, (y + ROOM) * unit, 0] }, played]}>
            <Svg viewBox={`${-ROOM} ${-ROOM} ${SPAN} ${SPAN}`} width="100%" height="100%">
                {layer.shapes.map((shape, index) => shape.ringed && <Path key={`ring-${index}`} d={shape.d} fill="none" stroke={COWORKER_TOOL_RING.color} strokeWidth={(shape.width ?? 0) + COWORKER_TOOL_RING.width} strokeLinecap="round" strokeLinejoin="round" />)}
                {layer.shapes.map((shape, index) => (
                    <Path key={`shape-${index}`} d={shape.d} fill={shape.fill ?? 'none'} stroke={shape.stroke} strokeWidth={shape.width} strokeLinecap="round" strokeLinejoin="round" />
                ))}
            </Svg>
        </Animated.View>
    )
}

function Dot({ index, size, color, phase }: { index: number; size: number; color: string; phase: number }) {
    const { track, offset } = DOTS[index]!
    const played = useTrack(track, size, { offset, phase })
    return <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }, played]} />
}

const BUBBLE_SHARE = 0.5
const BUBBLE_MIN = 15
const BUBBLE_OUT = 0.42

// Over its head: what it has in mind, or the hand it raises.
function Bubble({ act, size, phase }: { act: CoworkerAct; size: number; phase: number }) {
    const theme = useTheme()
    const side = Math.max(BUBBLE_MIN, Math.round(size * BUBBLE_SHARE))
    const dot = Math.max(2, side * 0.15)
    return (
        <View style={{ position: 'absolute', top: -side * BUBBLE_OUT, end: -side * BUBBLE_OUT, width: side, height: side, borderRadius: side / 2, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: dot * 0.6 }}>
            {act === 'waiting' ? <Icon name="hand" size={side * 0.66} color={theme.foreground} /> : DOTS.map((_, index) => <Dot key={index} index={index} size={dot} color={theme.foreground} phase={phase} />)}
        </View>
    )
}

const BUBBLED: ReadonlySet<CoworkerAct> = new Set(['thinking', 'working', 'waiting'])

// Ported from packages/ui/src/iso-grid/components/buddy/BuddyTool.tsx: what the coworker does its work
// with, standing in front of it.
export function BuddyTool({ act, size, phase = 0 }: { act: CoworkerAct; size: number; phase?: number }) {
    if (BUBBLED.has(act))
        return (
            <Animated.View key={act === 'waiting' ? act : 'busy'} entering={FADE_IN} style={StyleSheet.absoluteFill}>
                <Bubble act={act} size={size} phase={phase} />
            </Animated.View>
        )
    if (!isToolGesture(act)) return null
    const tool = COWORKER_TOOLS[act]
    const side = tool.side * size
    const mirrored = I18nManager.isRTL && act !== 'running'
    return (
        <Animated.View key={act} entering={FADE_IN} style={{ position: 'absolute', start: tool.at[0] * size, top: tool.at[1] * size, width: side, height: side }}>
            <View style={{ flex: 1, transform: mirrored ? [{ scaleX: -1 }] : undefined }}>
                {tool.layers.map(layer => (
                    <Layer key={layer.id} layer={layer} track={TOOL_TRACKS[act][layer.id]} side={side} phase={phase} />
                ))}
            </View>
        </Animated.View>
    )
}
