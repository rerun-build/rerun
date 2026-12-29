'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { Appear } from '@rerun/ui/motion'

// How the sign-in went, on the corner of the app that was being connected. It sits on the app's own
// white tile, so its cut-out is white in both themes.
export function SignInBadge({ connected }: { connected: boolean }) {
    return (
        <Appear preset="pop" delay={0.1} className="absolute -end-1.5 -bottom-1.5">
            <span className="flex rounded-full bg-card p-[3px] shadow-sm">
                <GlassStatus size="md" animated tone={connected ? 'success' : 'destructive'} />
            </span>
        </Appear>
    )
}
