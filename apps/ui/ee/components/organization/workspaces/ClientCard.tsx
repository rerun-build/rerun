'use client'

import { PANEL_CARD, PANEL_CARD_INTERACTIVE } from '@rerun/ui/primitives'
import Link from 'next/link'

import { consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import { cn } from '@/lib/utils'

import type { WriteGuard } from '../frame/WriteGuard'
import { ClientCrew, clientBandStyle } from '../page/ClientBand'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleWorkspace } from '../types'
import { CardAction, CardMenu, type CardActions } from './CardActions'
import { StatusBadge } from './StatusBadge'
import type { ClientChange } from './useClientChanges'
import { useClientLine } from './useClientLine'

type ClientCardProps = { workspace: ConsoleWorkspace; held: WriteGuard; actions: CardActions; pending: ClientChange | null }

export function ClientCard({ workspace, held, actions, pending }: ClientCardProps) {
    const line = useClientLine()(workspace)
    const { id, name, iconUrl } = workspace
    return (
        <article data-console-target="workspace" className={cn(PANEL_CARD, PANEL_CARD_INTERACTIVE, '@container relative flex h-full flex-col overflow-hidden')}>
            <div className="relative flex h-40 items-end justify-center overflow-hidden" style={clientBandStyle(workspace)}>
                <ClientCrew workspace={workspace} />
                <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                    <span className="rounded-full bg-background/70 backdrop-blur-sm">
                        <StatusBadge workspace={workspace} />
                    </span>
                    <span className="relative z-10 flex items-center gap-1.5">
                        <CardAction workspace={workspace} held={held} actions={actions} pending={pending} />
                        <CardMenu workspace={workspace} held={held} actions={actions} pending={pending} />
                    </span>
                </div>
            </div>
            <div className="flex min-h-16 flex-1 items-center gap-3 px-4 py-3">
                <SquareLogo name={name} iconUrl={iconUrl} />
                <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="flex text-sm leading-tight font-medium">
                        <Link href={consoleWorkspacePath(id)} className="min-w-0 truncate rounded-sm outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
                            {name}
                        </Link>
                    </h2>
                    <p className="line-clamp-2 text-xs leading-snug text-pretty break-words text-muted-foreground tabular-nums">{line}</p>
                </div>
            </div>
        </article>
    )
}
