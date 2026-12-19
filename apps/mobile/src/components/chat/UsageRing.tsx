import type { ReactNode } from 'react'
import { View } from 'react-native'
import Svg, { Circle, G } from 'react-native-svg'

import { usageTone } from '@/components/providers/bits'
import { useTheme } from '@/theme/theme'
import type { ChipUsage } from '@/types/model'

// The web's UsageRing (apps/ui/components/agent/UsageRing.tsx), scaled from its 18px to the chip's 20.
export const RING_SIZE = 20
export const RING_CENTER = RING_SIZE / 2

// `color`: the tone of the filled part, a plan's by default.
export function Arc({ radius, stroke, percent, color }: { radius: number; stroke: number; percent: number; color?: string }) {
    const theme = useTheme()
    const circumference = 2 * Math.PI * radius
    const filled = circumference * (Math.min(Math.max(percent, 0), 100) / 100)
    return (
        <>
            <Circle cx={RING_CENTER} cy={RING_CENTER} r={radius} fill="none" strokeWidth={stroke} stroke={theme.foreground} strokeOpacity={0.15} />
            {filled > 0 && <Circle cx={RING_CENTER} cy={RING_CENTER} r={radius} fill="none" strokeWidth={stroke} strokeLinecap="round" stroke={color ?? usageTone(theme, percent)} strokeDasharray={`${filled} ${circumference}`} />}
        </>
    )
}

// A provider's mark inside the rings of its plan: the session inside, the longer window outside.
export function UsageRing({ usage, logo }: { usage: ChipUsage; logo: (size: number) => ReactNode }) {
    const double = usage.outer !== null
    return (
        <View style={{ width: RING_SIZE, height: RING_SIZE, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} style={{ position: 'absolute' }}>
                <G transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}>
                    {usage.outer !== null && <Arc radius={9.3} stroke={1.3} percent={usage.outer} />}
                    <Arc radius={double ? 7 : 9.15} stroke={double ? 1.3 : 1.7} percent={usage.inner} />
                </G>
            </Svg>
            {logo(double ? 9 : 12)}
        </View>
    )
}
