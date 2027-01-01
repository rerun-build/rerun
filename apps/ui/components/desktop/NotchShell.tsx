import type { ReactNode } from 'react'

const SHOULDER = 'absolute top-0 size-3'

// The tab hung from the top edge of a coworker's screen. Render it inside a positioned box.
export function NotchShell({ children }: { children: ReactNode }) {
    return (
        <div className="absolute top-0 left-1/2 z-10 flex max-w-[calc(100%-3rem)] -translate-x-1/2 items-center gap-1 rounded-b-xl bg-popover px-1.5 pt-0.5 pb-1.5 text-popover-foreground">
            <span aria-hidden className={`${SHOULDER} end-full bg-[radial-gradient(circle_at_0_100%,transparent_calc(0.75rem-0.5px),var(--popover)_0.75rem)]`} />
            <span aria-hidden className={`${SHOULDER} start-full bg-[radial-gradient(circle_at_100%_100%,transparent_calc(0.75rem-0.5px),var(--popover)_0.75rem)]`} />
            {children}
        </div>
    )
}
