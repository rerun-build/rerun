'use client'

import type { AuditEvent } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import type { ReactNode } from 'react'

import { ArrowRightIcon } from '@/lib/icons'

import { useAuditText } from './audit-shared'

// Under its line in the log: who, when, the change, where it came from.
export function AuditEventDetail({ event }: { event: AuditEvent }) {
    const text = useAuditText()
    const actor = event.actor
    const by = actor.kind === 'member' ? actor.email : actor.kind === 'coworker' ? text.t('coworker') : actor.kind === 'apiKey' ? text.t('sources.api') : null
    return (
        <div className="pb-3">
            <dl className="ms-13 me-4 grid gap-x-6 gap-y-2 rounded-lg bg-background/70 px-3 py-2.5 text-sm @lg:grid-cols-2">
                <Detail label={text.t('detail.who')}>
                    {text.actorName(actor)}
                    {by && <span className="text-muted-foreground"> · {by}</span>}
                </Detail>
                <Detail label={text.t('detail.when')}>
                    <span className="first-letter:uppercase">{text.fullDate(event.at)}</span>
                </Detail>
                {(event.before || event.after) && (
                    <Detail label={text.t('detail.change')}>
                        <span className="flex flex-wrap items-center gap-1.5">
                            {event.before && (
                                <Badge size="xs" tone="neutral" glow={false} className="line-through decoration-muted-foreground/60">
                                    {event.before}
                                </Badge>
                            )}
                            {event.before && event.after && <ArrowRightIcon className="size-3 text-muted-foreground rtl:rotate-180" />}
                            {event.after && (
                                <Badge size="xs" tone="brand" glow={false}>
                                    {event.after}
                                </Badge>
                            )}
                        </span>
                    </Detail>
                )}
                <Detail label={text.t('detail.source')}>{text.t(`sources.${event.source}`)}</Detail>
            </dl>
        </div>
    )
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{children}</dd>
        </div>
    )
}
