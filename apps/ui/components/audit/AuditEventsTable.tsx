'use client'

import { type AuditEvent, auditCategoryOf } from '@rerun/contracts'
import { formatDate } from '@rerun/i18n/format'
import { useLocale } from 'next-intl'
import { Fragment, useMemo, useState } from 'react'

import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Section } from '@/components/usage/UsageParts'
import { ChevronRightIcon, SearchIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AuditActorAvatar, CATEGORY_ICONS, useAuditText } from './audit-shared'

const PAGE = 15
const GRID = 'grid-cols-[6.5rem_minmax(0,0.9fr)_minmax(0,1.9fr)_minmax(0,0.7fr)_1rem]'

// The runs table of the Usage dialog, on the events of the log, broken into days.
export function AuditEventsTable({ events, onOpen }: { events: AuditEvent[]; onOpen: (event: AuditEvent) => void }) {
    const text = useAuditText()
    const locale = useLocale()
    const [query, setQuery] = useState('')
    const [shown, setShown] = useState(PAGE)

    const matching = useMemo(() => {
        const needle = query.trim().toLowerCase()
        if (!needle) return events
        return events.filter(event => [text.sentence(event), text.actorName(event.actor), event.box ?? ''].some(value => value.toLowerCase().includes(needle)))
    }, [events, query, text])
    const visible = matching.slice(0, shown)
    const dayOf = (iso: string) => formatDate(iso, locale, { weekday: 'long', month: 'long', day: 'numeric' })
    const timeOf = (iso: string) => formatDate(iso, locale, { hour: '2-digit', minute: '2-digit' })

    return (
        <Section
            title={
                <span>
                    {text.t('table.title')} <span className="font-normal text-muted-foreground tabular-nums">{matching.length}</span>
                </span>
            }
            actions={
                <InputGroup className="h-8 w-full sm:w-56">
                    <InputGroupAddon>
                        <SearchIcon />
                    </InputGroupAddon>
                    <InputGroupInput value={query} onChange={event => setQuery(event.target.value)} placeholder={text.t('filters.search')} />
                </InputGroup>
            }
        >
            <div className="@container min-w-0 overflow-hidden rounded-xl ring-1 ring-border">
                <div className={cn('hidden gap-3 border-b bg-muted/40 px-3 py-2 text-[11px] font-medium text-muted-foreground @2xl:grid', GRID)}>
                    <span>{text.t('table.when')}</span>
                    <span>{text.t('table.who')}</span>
                    <span>{text.t('table.what')}</span>
                    <span>{text.t('table.box')}</span>
                    <span />
                </div>
                <ul className="divide-y">
                    {visible.map((event, index) => {
                        const CategoryIcon = CATEGORY_ICONS[auditCategoryOf(event)]
                        const newDay = (index === 0 || dayOf(visible[index - 1].at) !== dayOf(event.at))
                        return (
                            <Fragment key={event.id}>
                                {newDay && <li className="bg-muted/40 px-3 py-1.5 text-[11px] font-medium text-muted-foreground first-letter:uppercase">{dayOf(event.at)}</li>}
                                <li>
                                    <button type="button" onClick={() => onOpen(event)} className="group w-full px-3 py-2 text-start text-sm transition-colors hover:bg-muted/40">
                                        <div className={cn('hidden items-center gap-3 @2xl:grid', GRID)}>
                                            <span className="text-xs text-muted-foreground tabular-nums">{timeOf(event.at)}</span>
                                            <span className="flex min-w-0 items-center gap-2">
                                                <AuditActorAvatar actor={event.actor} size={20} />
                                                <span className="truncate">{text.actorName(event.actor)}</span>
                                            </span>
                                            <span className="flex min-w-0 items-center gap-2">
                                                <CategoryIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                                <span className="truncate">{text.sentence(event)}</span>
                                            </span>
                                            <span className="truncate text-xs text-muted-foreground">{event.box ?? text.t('filters.noBox')}</span>
                                            <ChevronRightIcon className="size-4 text-muted-foreground opacity-40 transition-opacity group-hover:opacity-100" />
                                        </div>
                                        <div className="flex items-start gap-2.5 @2xl:hidden">
                                            <AuditActorAvatar actor={event.actor} size={24} />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="truncate font-medium">{text.actorName(event.actor)}</span>
                                                    <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{timeOf(event.at)}</span>
                                                </div>
                                                <p className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                                                    <CategoryIcon className="mt-px size-3.5 shrink-0" />
                                                    <span className="min-w-0">{event.box ? `${text.sentence(event)} · ${event.box}` : text.sentence(event)}</span>
                                                </p>
                                            </div>
                                        </div>
                                    </button>
                                </li>
                            </Fragment>
                        )
                    })}
                    {matching.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted-foreground">{text.t('table.none')}</li>}
                </ul>
                {matching.length > shown && (
                    <button type="button" onClick={() => setShown(count => count + PAGE)} className="w-full border-t px-3 py-2 text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                        {text.t('table.more', { count: Math.min(PAGE, matching.length - shown) })}
                    </button>
                )}
            </div>
        </Section>
    )
}
