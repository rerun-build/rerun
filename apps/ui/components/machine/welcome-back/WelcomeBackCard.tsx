'use client'

import { Appear } from '@rerun/ui/motion'

import { BRAND_BAND_COLORS, ShaderBand } from '@/components/ui/shader-band'

import { SwapText, useWelcomeTitle, WakingFace, WelcomeLine, WakeProgress } from './WelcomeParts'
import { useAwakeCount, type WelcomeBackProps } from './welcome-stage'

const SHOWN = 5

// The greeting on a colourful band, the team at its foot, waking one after the other.
export function WelcomeBackCard({ titleId, firstName, coworkers, stage }: WelcomeBackProps & { titleId: string }) {
    const title = useWelcomeTitle(stage, firstName)
    const team = coworkers.slice(0, SHOWN)
    const awake = useAwakeCount(stage, team.length)

    return (
        <Appear preset="lift" className="w-full max-w-md">
            <div className="relative isolate overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
                <div className="absolute inset-x-0 top-0 -z-10 h-60">
                    <ShaderBand colors={BRAND_BAND_COLORS} />
                </div>
                <h1 id={titleId} className="flex h-36 items-center justify-center px-6 pt-4 text-center text-2xl font-medium tracking-tight text-balance text-white">
                    <SwapText text={title} />
                </h1>
                <div className="flex items-end justify-center gap-2.5 px-6">
                    {team.map((coworker, index) => (
                        <WakingFace key={coworker.id} agentId={coworker.id} awake={index < awake} size={52} />
                    ))}
                </div>
                <div className="flex flex-col items-center gap-4 px-6 pt-6 pb-7 text-center">
                    <WelcomeLine stage={stage} />
                    <WakeProgress stage={stage} className="max-w-64" />
                </div>
            </div>
        </Appear>
    )
}
