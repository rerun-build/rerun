'use client'

import type { AuditEvent } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import type { ReactNode } from 'react'

import { PANEL_CARD } from '@/components/ui/panel-row'
import { ArrowRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AuditActorAvatar, useAuditText } from './audit-shared'

export function AuditEventDetail({ event }: { event: AuditEvent }) {
    const text = useAuditText()
    const actor = event.actor
    return (
        <dl className={cn('@container divide-y', PANEL_CARD)}>
            <DetailRow label={text.t('detail.who')}>
                <span className="flex min-w-0 items-center gap-2">
                    <AuditActorAvatar actor={actor} size={24} />
                    <span className="min-w-0">
                        <span className="block truncate">{text.actorName(actor)}</span>
                        {actor.kind === 'member' && <span className="block truncate text-xs text-muted-foreground">{actor.email}</span>}
                        {actor.kind === 'coworker' && <span className="block truncate text-xs text-muted-foreground">{text.t('coworker')}</span>}
                        {actor.kind === 'apiKey' && <span className="block truncate text-xs text-muted-foreground">{text.t('sources.api')}</span>}
                    </span>
                </span>
            </DetailRow>
            <DetailRow label={text.t('detail.when')}>{text.fullDate(event.at)}</DetailRow>
            <DetailRow label={text.t('detail.what')}>{text.sentence(event)}</DetailRow>
            {(event.before || event.after) && (
                <DetailRow label={text.t('detail.change')}>
                    <span className="flex flex-wrap items-center gap-1.5">
                        {event.before && (
                            <Badge size="xs" tone="neutral" glow={false} className="line-through decoration-muted-foreground/60">
                                {event.before}
                            </Badge>
                        )}
                        {event.before && event.after && <ArrowRightIcon className="size-3 text-muted-foreground" />}
                        {event.after && (
                            <Badge size="xs" tone="brand" glow={false}>
                                {event.after}
                            </Badge>
                        )}
                    </span>
                </DetailRow>
            )}
            <DetailRow label={text.t('detail.box')}>{event.box ?? <span className="text-muted-foreground">{text.t('detail.noBox')}</span>}</DetailRow>
            <DetailRow label={text.t('detail.source')}>{text.t(`sources.${event.source}`)}</DetailRow>
        </dl>
    )
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1 px-3 py-2.5 @sm:flex-row @sm:items-center @sm:gap-4">
            <dt className="w-24 shrink-0 text-xs text-muted-foreground">{label}</dt>
            <dd className="min-w-0 flex-1 text-sm">{children}</dd>
        </div>
    )
}
