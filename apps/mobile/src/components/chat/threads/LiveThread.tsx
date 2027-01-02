import type { CoworkerAct } from '@rerun/contracts'
import { StyleSheet } from 'react-native'
import Animated from 'react-native-reanimated'

import { BorderBeam } from '@/components/ui/BorderBeam'
import { BrandGrain } from '@/components/ui/BrandGrain'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { useUnderBrand } from '@/data/useBrand'
import { FADE_IN, FADE_OUT } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import type { Coworker } from '@/types/coworker'

export type ThreadCoworker = Pick<Coworker, 'id' | 'kind'>

export const LIVE_CARD_HEIGHT = 64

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
