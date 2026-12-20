'use client'

import { type AuditEvent, auditCategoryOf } from '@rerun/contracts'
import { calendarDaysBetween, formatDate, messageDayLabel } from '@rerun/i18n/format'
import { PanelList, PanelSection } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useLocale } from 'next-intl'
import { useMemo, useState } from 'react'

import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { BoxIcon, ChevronDown, SearchIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AuditEventDetail } from './AuditEventDetail'
import { AuditActorAvatar, CATEGORY_ICONS, useAuditText } from './audit-shared'

const PAGE = 15
const GRID = '@3xl:grid @3xl:grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)_minmax(0,0.7fr)_4.5rem_1rem] @3xl:items-center'

type Day = { key: string; label: string; events: AuditEvent[] }

// "Today", "Yesterday", then the whole date: a day's title reads alone.
function dayLabel(iso: string, locale: string, now: number) {
    if (calendarDaysBetween(new Date(iso), new Date(now)) <= 1) return messageDayLabel(iso, locale, new Date(now))
    return formatDate(iso, locale, { weekday: 'long', month: 'long', day: 'numeric' })
}

// The events of the log, one list per day, each opening in place on what changed and where from.
export function AuditEventsTable({ events, now }: { events: AuditEvent[]; now: number }) {
    const text = useAuditText()
    const locale = useLocale()
    const [query, setQuery] = useState('')
    const [shown, setShown] = useState(PAGE)
    const [openId, setOpenId] = useState<string | null>(null)

    const matching = useMemo(() => {
        const needle = query.trim().toLowerCase()
        if (!needle) return events
        return events.filter(event => [text.sentence(event), text.actorName(event.actor), event.box ?? ''].some(value => value.toLowerCase().includes(needle)))
    }, [events, query, text])

    const days = useMemo(() => {
        const groups: Day[] = []
        for (const event of matching.slice(0, shown)) {
            const key = new Date(event.at).toDateString()
            const last = groups.at(-1)
            if (last?.key === key) last.events.push(event)
            else groups.push({ key, label: dayLabel(event.at, locale, now), events: [event] })
        }
        return groups
    }, [matching, shown, locale, now])

    return (
        <div className="@container flex flex-col gap-4">
            <PanelSection
                label={text.t('table.title', { count: matching.length })}
                description={text.t('table.description')}
                aside={
                    <InputGroup className="h-8 w-40 @md:w-56">
                        <InputGroupAddon>
                            <SearchIcon />
                        </InputGroupAddon>
                        <InputGroupInput value={query} onChange={event => setQuery(event.target.value)} placeholder={text.t('filters.search')} aria-label={text.t('filters.search')} />
                    </InputGroup>
                }
            />
            {matching.length === 0 ? (
                <PanelList>
                    <p className="px-4 py-8 text-center text-sm text-muted-foreground">{text.t('table.none')}</p>
                </PanelList>
            ) : (
                <div className="flex flex-col gap-5">
                    {days.map(day => (
                        <section key={day.key} className="flex flex-col gap-2">
                            <h4 className="text-xs font-medium text-muted-foreground first-letter:uppercase">{day.label}</h4>
                            <PanelList>
                                {day.events.map(event => (
                                    <EventRow key={event.id} event={event} open={openId === event.id} onToggle={() => setOpenId(current => (current === event.id ? null : event.id))} />
                                ))}
                            </PanelList>
                        </section>
                    ))}
                    {matching.length > shown && (
                        <button type="button" onClick={() => setShown(count => count + PAGE)} className="self-center rounded-lg px-3 py-1.5 text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:bg-muted/60 hover:text-foreground">
                            {text.t('table.more', { count: Math.min(PAGE, matching.length - shown) })}
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}

// Columns on a wide page, the actor over the sentence on a narrow one.
function EventRow({ event, open, onToggle }: { event: AuditEvent; open: boolean; onToggle: () => void }) {
    const text = useAuditText()
    const locale = useLocale()
    const CategoryIcon = CATEGORY_ICONS[auditCategoryOf(event)]
    const time = formatDate(event.at, locale, { hour: '2-digit', minute: '2-digit' })
    const box = event.box ?? text.t('filters.noBox')

    return (
        <div className="group/row">
            <button type="button" aria-expanded={open} onClick={onToggle} className={cn('flex w-full items-start gap-3 ps-4 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @3xl:items-center', PANEL_ROW_HOVER)}>
                <span className="mt-2.5 flex size-6 shrink-0 items-center justify-center @3xl:mt-0">
                    <AuditActorAvatar actor={event.actor} size={24} />
                </span>
                <span className={cn('min-w-0 flex-1 py-2.5 pe-4', PANEL_ROW_SEPARATOR)}>
                    <span className={cn('hidden gap-4', GRID)}>
                        <span className="truncate">{text.actorName(event.actor)}</span>
                        <span className="flex min-w-0 items-center gap-2">
                            <CategoryIcon className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className={open ? 'min-w-0 break-words' : 'truncate'}>{text.sentence(event)}</span>
                        </span>
                        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <BoxIcon className="size-3 shrink-0" />
                            <span className={open ? 'min-w-0 break-words' : 'truncate'}>{box}</span>
                        </span>
                        <span className="text-end text-xs whitespace-nowrap text-muted-foreground tabular-nums">{time}</span>
                        <ChevronDown className={cn('size-4 text-muted-foreground opacity-50 transition-transform duration-(--motion-fast) ease-standard', open && 'rotate-180 opacity-100')} />
                    </span>
                    <span className="block @3xl:hidden">
                        <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-medium">{text.actorName(event.actor)}</span>
                            <span className="shrink-0 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">{time}</span>
                        </span>
                        <span className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                            <CategoryIcon className="mt-px size-3.5 shrink-0" />
                            <span className="min-w-0">{text.t('table.inBox', { sentence: text.sentence(event), box })}</span>
                        </span>
                    </span>
                </span>
            </button>
            <AnimatedSize>{open && <AuditEventDetail event={event} />}</AnimatedSize>
        </div>
    )
}
