'use client'

import { MarqueeText } from '@/components/ui/marquee-text'
import type { ConnectionGroup } from '@/lib/engine/model-groups'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { PinIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'

export type PinnedRow = { group: ConnectionGroup; model: ConnectionGroup['models'][number] }

// Shown only on the row under the pointer or the keyboard; a screen without hover keeps it faint.
const ON_HOVER = 'opacity-0 group-hover/model:opacity-70 group-data-[selected=true]/model:opacity-70 hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-50'

// The pin of a model row, before its intelligence brain. It takes clicks on a greyed row too, whose
// item lets none through.
export function PinToggle({ modelName, pinned, onToggle }: { modelName: string; pinned: boolean; onToggle: () => void }) {
    const t = useTranslations('agent.modelSelector')
    const label = t(pinned ? 'unpin' : 'pin', { model: modelName })
    return (
        <button
            type="button"
            tabIndex={-1}
            aria-label={label}
            title={label}
            aria-pressed={pinned}
            onClick={event => {
                event.stopPropagation()
                onToggle()
            }}
            className={cn('pointer-events-auto inline-flex shrink-0 items-center rounded p-0.5 text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground', ON_HOVER)}
        >
            <PinIcon className="size-3.5" />
        </button>
    )
}

// A pinned model in the section of its own: the provider's logo leads, since the section mixes them,
// and the connection's name follows when two connections of one provider would read alike.
export function PinnedRowLabel({ row, showConnection }: { row: PinnedRow; showConnection: boolean }) {
    return (
        <span className="flex min-w-0 flex-1 items-center gap-2">
            <ProviderIcon provider={row.group.provider} className="size-3.5 shrink-0" />
            <MarqueeText className={cn('text-start', showConnection ? 'max-w-[70%] shrink-0' : 'flex-1')}>{row.model.label}</MarqueeText>
            {showConnection && <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{row.group.label}</span>}
        </span>
    )
}
