'use client'

import { terminalKind } from '@rerun/contracts'

import { ChevronRightIcon, TerminalIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { TerminalSession, TerminalStatus } from './types'

// A job shows how it goes, a shell the sign of its prompt.
export function SessionGlyph({ session }: { session: TerminalSession }) {
    if (terminalKind(session.target) === 'shell') return <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
    return (
        <span className="relative shrink-0">
            <TerminalIcon className="size-3.5 text-muted-foreground" />
            <span className={cn('absolute -end-0.5 -top-0.5 size-1.5 rounded-full ring-2 ring-background', jobDot(session.status))} />
        </span>
    )
}

function jobDot(status: TerminalStatus): string {
    if (status.state === 'live') return 'bg-brand'
    if (status.state !== 'over' || status.reason !== 'ended' || status.exitCode === null) return 'bg-muted-foreground'
    return status.exitCode === 0 ? 'bg-success' : 'bg-destructive'
}
