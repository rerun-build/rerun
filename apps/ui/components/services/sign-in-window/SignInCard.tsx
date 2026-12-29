'use client'

import { ShaderBand, useDeepBandColors } from '@/components/ui/shader-band'

import { SignInAction } from './SignInAction'
import { SignInGround } from './SignInGround'
import { SignInPair } from './SignInPair'
import { SignInWords } from './SignInWords'
import type { SignInWindowProps } from './types'

// The twin of the partner's card: same size, same places, in the brand's colours.
export function SignInCard({ service, outcome, onClose }: SignInWindowProps) {
    const bandColors = useDeepBandColors()
    return (
        <SignInGround>
            <div className="relative flex h-40 shrink-0 justify-center pt-11">
                <ShaderBand colors={bandColors} grain="light" />
                <SignInPair service={service} outcome={outcome} className="h-fit [--foreground:#fff] [--muted-foreground:#fff]" />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-6">
                <SignInWords service={service} outcome={outcome} />
            </div>
            <div className="shrink-0 border-t border-border/60 p-4">
                <SignInAction outcome={outcome} onClose={onClose} />
            </div>
        </SignInGround>
    )
}
