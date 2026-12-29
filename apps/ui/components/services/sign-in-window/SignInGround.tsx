import type { ReactNode } from 'react'

const DOTS = { backgroundImage: 'radial-gradient(var(--border) 1px, transparent 0)', backgroundSize: '20px 20px' }

// The dotted page and the card in its middle, sized like the partner's so the eye finds everything where it was.
export function SignInGround({ children }: { children?: ReactNode }) {
    return (
        <main style={DOTS} className="flex size-full items-center justify-center bg-background p-5 text-foreground max-[420px]:p-3">
            <div className="flex h-full max-h-[600px] w-full max-w-[380px] flex-col overflow-hidden rounded-xl border border-border/60 bg-card shadow-md">{children}</div>
        </main>
    )
}
