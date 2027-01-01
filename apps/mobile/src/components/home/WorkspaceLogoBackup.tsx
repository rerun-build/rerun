import type { MachineBackupView } from '@rerun/contracts'
import { useEffect, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { G } from 'react-native-svg'

import { Arc, RING_CENTER, RING_SIZE } from '@/components/chat/UsageRing'
import { useMachineBackup } from '@/data/machine-transition'
import { FADE_IN, FADE_OUT } from '@/theme/motion'
import { useTheme } from '@/theme/theme'

const TURN_MS = 1600
// With no last backup to go by, the arc only turns.
const TURNING_PERCENT = 25
const LOGO_GAP = 3

// How far the backup is, as an arc `size` points wide.
export function BackupRing({ backup, size, stroke = 1.7 }: { backup: MachineBackupView; size: number; stroke?: number }) {
    const theme = useTheme()
    const reducedMotion = useReducedMotion()
    const progress = backup === 'done' ? 1 : backup.progress
    const turning = progress === null && !reducedMotion
    const turn = useSharedValue(0)
    useEffect(() => {
        if (!turning) return
        turn.value = withRepeat(withTiming(360, { duration: TURN_MS, easing: Easing.linear }), -1, false)
        return () => {
            cancelAnimation(turn)
            turn.value = 0
        }
    }, [turning, turn])
    const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
    return (
        <Animated.View style={[{ width: size, height: size }, style]}>
            <Svg width={size} height={size} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}>
                <G transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}>
                    <Arc radius={RING_CENTER - stroke / 2} stroke={stroke} percent={progress === null ? TURNING_PERCENT : progress * 100} color={theme.brandText} />
                </G>
            </Svg>
        </Animated.View>
    )
}

// The outline of the workspace's logo fills up while its machine is backed up, as on the web.
export function WorkspaceLogoBackup({ size, children }: { size: number; children: ReactNode }) {
    const backup = useMachineBackup()
    const ring = size + 2 * LOGO_GAP
    return (
        <View>
            {children}
            {backup && (
                <Animated.View entering={FADE_IN} exiting={FADE_OUT} pointerEvents="none" style={[StyleSheet.absoluteFill, { top: -LOGO_GAP, left: -LOGO_GAP, right: -LOGO_GAP, bottom: -LOGO_GAP }]}>
                    <BackupRing backup={backup} size={ring} stroke={1.2} />
                </Animated.View>
            )}
        </View>
    )
}
