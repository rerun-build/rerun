import { takeLivePhase, type ThreadActivity } from '@rerun/contracts'
import { useLayoutEffect, useState, type ComponentProps } from 'react'
import Animated from 'react-native-reanimated'

import { AppText } from '@/components/ui/AppText'
import { TextShimmer } from '@/components/ui/TextShimmer'
import { ROLL_IN, ROLL_OUT } from '@/theme/motion'

// Where a row stands in every movement while what it shows runs, null otherwise and until it has its place.
export function useLivePhase(id: string, running: boolean): number | null {
    const [phase, setPhase] = useState<number | null>(null)
    useLayoutEffect(() => {
        if (!running) return
        const place = takeLivePhase(id)
        // eslint-disable-next-line react-hooks/set-state-in-effect -- taken while rendering, a place would be lost with a render React drops
        setPhase(place.phase)
        return () => {
            place.release()
            setPhase(null)
        }
    }, [id, running])
    return running ? phase : null
}

type LiveActivityProps = { activity: ThreadActivity; phase: number } & Pick<ComponentProps<typeof AppText>, 'variant' | 'style' | 'maxFontSizeMultiplier'>

// What a coworker does right now, in moving text: each new label rolls in as the last one leaves.
export function LiveActivity({ activity, phase, variant = 'footnote', ...text }: LiveActivityProps) {
    return (
        <Animated.View key={activity.label} entering={ROLL_IN} exiting={ROLL_OUT}>
            <TextShimmer phase={phase}>
                <AppText variant={variant} tone="muted" numberOfLines={1} {...text}>
                    {activity.label}
                </AppText>
            </TextShimmer>
        </Animated.View>
    )
}
