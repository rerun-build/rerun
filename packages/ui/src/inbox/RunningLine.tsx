'use client'

import { Loader2Icon } from '../icons'
import { useKitTranslations } from '../locale'
import { CoworkerFace } from './CoworkerFace'
import { PILL_STACK_SIZE } from './InboxPill'

export function RunningLine({ agentIds }: { agentIds: string[] }) {
    const t = useKitTranslations()
    const stack = [...new Set(agentIds)].slice(0, PILL_STACK_SIZE)
    return (
        <div className="mx-3 mb-1 flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            <Loader2Icon className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
                {t.rich('inbox.running', { count: agentIds.length, n: chunks => <span className="tabular-nums">{chunks}</span> })}
            </span>
            <span aria-hidden className="flex shrink-0 -space-x-1.5">
                {stack.map(agentId => (
                    <CoworkerFace key={agentId} agentId={agentId} size={18} />
                ))}
            </span>
        </div>
    )
}
