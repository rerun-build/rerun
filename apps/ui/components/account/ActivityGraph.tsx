'use client'

import { formatDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'

import { ACTIVITY_LEVELS, activityLevel, weekColumns, type ActivityDay } from '@/lib/account/year'
import { cn } from '@/lib/utils'

const WEEKDAY_ROWS = [0, 2, 4]
const GAP = 3
const LABELS = 32
// Near an edge the bubble is pinned to that side instead of centred, so it never runs out of the page.
const PIN_ROOM = 110
const PIN_SHIFT = { start: 'translate-x-0', center: '-translate-x-1/2', end: '-translate-x-full' }

type Hovered = { day: ActivityDay; left: number; top: number; pin: keyof typeof PIN_SHIFT }

const noon = (date: string) => `${date}T12:00:00Z`

// The cell grows with the room the graph has; below `min` the graph scrolls, the latest weeks in view.
function useCellSize(frame: RefObject<HTMLDivElement | null>, weeks: number, min: number, max: number) {
    const [cell, setCell] = useState(min)
    useEffect(() => {
        const element = frame.current
        if (!element) return
        const observer = new ResizeObserver(([entry]) => {
            const fit = Math.floor((entry.contentRect.width - LABELS + GAP) / weeks) - GAP
            setCell(Math.max(min, Math.min(max, fit)))
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [frame, weeks, min, max])
    return cell
}

// A year of days in Monday-started weeks, one cell a day, its shade the runs of that day against the
// busiest one; its bubble says whether the person had the app open.
export function ActivityGraph({ days, minCell = 11, maxCell = 15, className }: { days: ActivityDay[]; minCell?: number; maxCell?: number; className?: string }) {
    const t = useTranslations('account.overview.graph')
    const locale = useLocale()
    const frame = useRef<HTMLDivElement>(null)
    const scroller = useRef<HTMLDivElement>(null)
    const [hovered, setHovered] = useState<Hovered | null>(null)

    const weeks = useMemo(() => weekColumns(days), [days])
    const cell = useCellSize(frame, weeks.length, minCell, maxCell)
    const busiest = useMemo(() => Math.max(0, ...days.map(day => day.runs)), [days])
    const total = useMemo(() => days.reduce((sum, day) => sum + day.runs, 0), [days])

    const months = useMemo(
        () =>
            weeks.flatMap((week, index) => {
                const first = week[0].date
                const previous = weeks[index - 1]?.[0].date
                const next = weeks[index + 1]?.[0].date
                // The first week's month leaves its place when the next week already starts another one.
                const opens = previous ? first.slice(5, 7) !== previous.slice(5, 7) : !next || next.slice(5, 7) === first.slice(5, 7)
                return opens ? [{ index, label: formatDate(noon(first), locale, { month: 'short' }) }] : []
            }),
        [weeks, locale],
    )

    useEffect(() => {
        const element = scroller.current
        // Right to left, scrolling runs from 0 to negative values: the latest weeks are at the far end.
        if (element) element.scrollTo({ left: getComputedStyle(element).direction === 'rtl' ? -element.scrollWidth : element.scrollWidth })
    }, [cell])

    const step = cell + GAP

    const hover = (day: ActivityDay, target: HTMLElement) => {
        const bounds = frame.current?.getBoundingClientRect()
        if (!bounds) return
        const box = target.getBoundingClientRect()
        const centre = box.left - bounds.left + cell / 2
        const pin = centre < PIN_ROOM ? 'start' : centre > bounds.width - PIN_ROOM ? 'end' : 'center'
        setHovered({ day, left: pin === 'start' ? centre - cell / 2 : pin === 'end' ? centre + cell / 2 : centre, top: box.top - bounds.top, pin })
    }

    return (
        <div ref={frame} className={cn('relative min-w-0', className)}>
            <div className="flex gap-2">
                <div aria-hidden className="flex w-6 shrink-0 flex-col pt-5 text-[10px] text-muted-foreground" style={{ gap: GAP }}>
                    {Array.from({ length: 7 }, (_, row) => (
                        <span key={row} className="leading-none" style={{ height: cell, lineHeight: `${cell}px` }}>
                            {WEEKDAY_ROWS.includes(row) ? formatDate(new Date(Date.UTC(2024, 0, 1 + row)), locale, { weekday: 'short', timeZone: 'UTC' }) : ''}
                        </span>
                    ))}
                </div>
                <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none]" onScroll={() => setHovered(null)}>
                    <div className="relative" style={{ width: weeks.length * step - GAP }}>
                        <div aria-hidden className="relative h-5 text-[10px] text-muted-foreground">
                            {months.map(month => (
                                <span key={month.index} className="absolute top-0 whitespace-nowrap" style={{ insetInlineStart: month.index * step }}>
                                    {month.label}
                                </span>
                            ))}
                        </div>
                        <div role="img" aria-label={t('label', { count: total })} className="flex" style={{ gap: GAP }} onPointerLeave={() => setHovered(null)}>
                            {weeks.map(week => (
                                <div key={week[0].date} className="flex flex-col" style={{ gap: GAP }}>
                                    {week.map(day => (
                                        <span
                                            key={day.date}
                                            onPointerEnter={event => hover(day, event.currentTarget)}
                                            className={cn('block rounded-[3px] transition-[box-shadow] duration-(--motion-fast) ease-standard', hovered?.day.date === day.date && 'ring-2 ring-foreground/40')}
                                            style={{ width: cell, height: cell, background: `var(--heat-${activityLevel(day.runs, busiest)})` }}
                                        />
                                    ))}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {hovered && (
                <div role="tooltip" className={cn('pointer-events-none absolute z-10 -translate-y-full rounded-md bg-foreground px-2 py-1 text-xs whitespace-nowrap text-background shadow-md', PIN_SHIFT[hovered.pin])} style={{ left: hovered.left, top: hovered.top - 6 }}>
                    <span className="font-medium">{t('runs', { count: hovered.day.runs })}</span>
                    <span className="opacity-70"> · {formatDate(noon(hovered.day.date), locale, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                    {hovered.day.here && <span className="opacity-70"> · {t('here')}</span>}
                </div>
            )}

            <div aria-hidden className="mt-2 flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
                {t('less')}
                {Array.from({ length: ACTIVITY_LEVELS + 1 }, (_, level) => (
                    <span key={level} className="block rounded-[3px]" style={{ width: cell, height: cell, background: `var(--heat-${level})` }} />
                ))}
                {t('more')}
            </div>
        </div>
    )
}
