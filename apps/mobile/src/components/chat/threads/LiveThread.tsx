import { takeLivePhase, type CoworkerAct, type ThreadActivity } from '@rerun/contracts'
import { useLayoutEffect, useState } from 'react'
import { StyleSheet } from 'react-native'
import Animated from 'react-native-reanimated'

import { AppText } from '@/components/ui/AppText'
import { BorderBeam } from '@/components/ui/BorderBeam'
import { BrandGrain } from '@/components/ui/BrandGrain'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { TextShimmer } from '@/components/ui/TextShimmer'
import { useUnderBrand } from '@/data/useBrand'
import { FADE_IN, FADE_OUT, ROLL_IN, ROLL_OUT } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import type { Coworker } from '@/types/coworker'

export type ThreadCoworker = Pick<Coworker, 'id' | 'kind'>

export const LIVE_CARD_HEIGHT = 64

// Where a row stands in every movement of its card while it runs, null otherwise and until it has its place.
export function useLivePhase(threadId: string, running: boolean): number | null {
    const [phase, setPhase] = useState<number | null>(null)
    useLayoutEffect(() => {
        if (!running) return
        const place = takeLivePhase(threadId)
        // eslint-disable-next-line react-hooks/set-state-in-effect -- taken while rendering, a place would be lost with a render React drops
        setPhase(place.phase)
        return () => {
            place.release()
            setPhase(null)
        }
    }, [threadId, running])
    return running ? phase : null
}

export function LiveBackdrop({ phase, radius }: { phase: number; radius: number }) {
    const theme = useTheme()
    return (
        <Animated.View pointerEvents="none" entering={FADE_IN} exiting={FADE_OUT} style={StyleSheet.absoluteFill}>
            <BorderBeam radius={radius} surface={theme.card} phase={phase} even />
        </Animated.View>
    )
}

const STAGE = 44
const STAGE_RADIUS = 10

// The coworker on its stage of grain. The Chief of Staff's orb has the grain's own indigo: it stands on a quiet
// tile, and so does everyone under an organization's brand, whose colour the grain does not have.
export function LiveFace({ coworker, act, phase }: { coworker: ThreadCoworker; act: CoworkerAct; phase: number }) {
    const theme = useTheme()
    const underBrand = useUnderBrand()
    return (
        <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={{ width: STAGE, height: STAGE, marginStart: -3, alignItems: 'center', justifyContent: 'center', borderRadius: STAGE_RADIUS, backgroundColor: theme.muted }}>
            {coworker.kind !== 'foreman' && !underBrand && <BrandGrain phase={phase} radius={STAGE_RADIUS} />}
            <CoworkerFace coworker={{ ...coworker, status: 'working' }} size={30} act={act} phase={phase} />
        </Animated.View>
    )
}

export function LiveActivity({ activity, phase }: { activity: ThreadActivity; phase: number }) {
    return (
        <Animated.View key={activity.label} entering={ROLL_IN} exiting={ROLL_OUT}>
            <TextShimmer phase={phase}>
                <AppText variant="footnote" tone="muted" numberOfLines={1}>
                    {activity.label}
                </AppText>
            </TextShimmer>
        </Animated.View>
    )
}
