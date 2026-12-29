'use client'

import { DAY_MS, ROUTINE_MINUTES, ROUTINE_MONTH_DAYS, ROUTINE_REPEATS, ROUTINE_WEEK_STEPS, ROUTINE_WEEKDAYS, toggleWeekday, type ManualSchedule, type RoutineTiming } from '@rerun/contracts'
import { formatDate, shortUntil, weekdayName } from '@rerun/i18n/format'
import { useFieldSurface } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { Calendar } from '@/components/ui/calendar'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { CalendarIcon, ClockIcon, WandSparklesIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { SchedulePickerProps } from './useManualSchedule'

// Past a week, `shortUntil` gives a date: the one already on the line.
const WEEK_MS = 7 * DAY_MS

const dayOfIso = (iso: string) => {
    const [year, month, day] = iso.split('-').map(Number)
    return new Date(year, month - 1, day)
}
const isoOfDay = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`

type PartProps = { manual: ManualSchedule; patch: (change: Partial<ManualSchedule>) => void; disabled?: boolean }

export function DayToggles({ manual, patch, disabled }: PartProps) {
    const locale = useLocale()
    const toggle = (day: number) => {
        const days = toggleWeekday(manual.days, day)
        if (days) patch({ days })
    }
    return (
        <div className="flex gap-1">
            {ROUTINE_WEEKDAYS.map(day => {
                const on = manual.days.includes(day)
                return (
                    <button
                        key={day}
                        type="button"
                        aria-pressed={on}
                        aria-label={weekdayName(day, locale)}
                        disabled={disabled}
                        onClick={() => toggle(day)}
                        className={cn(
                            'flex h-8 min-w-7 flex-1 items-center justify-center rounded-lg text-xs font-medium outline-none transition-colors duration-(--motion-fast) ease-standard focus-visible:ring-3 focus-visible:ring-foreground/6 disabled:pointer-events-none disabled:opacity-50',
                            on ? 'bg-foreground text-background' : 'bg-foreground/5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
                        )}
                    >
                        {weekdayName(day, locale, 'narrow')}
                    </button>
                )
            })}
        </div>
    )
}

export function TimeField({ manual, patch, disabled }: PartProps) {
    const t = useTranslations('agent.agentPanelScheduled.picker')
    return <Input type="time" aria-label={t('time')} value={manual.time} disabled={disabled} onChange={event => event.target.value && patch({ time: event.target.value })} className="h-8 w-28 text-sm text-foreground tabular-nums [&::-webkit-calendar-picker-indicator]:hidden" />
}

export function DateField({ manual, patch, today, disabled }: PartProps & { today: string }) {
    const locale = useLocale()
    const surface = useFieldSurface('trigger')
    const [open, setOpen] = useState(false)
    const selected = dayOfIso(manual.date)
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger disabled={disabled} className={cn('flex h-8 items-center gap-2 px-3 text-sm whitespace-nowrap text-foreground', surface)}>
                <CalendarIcon className="size-3.5 text-muted-foreground" />
                {formatDate(selected, locale, { weekday: 'short', month: 'short', day: 'numeric' })}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-3">
                <Calendar
                    mode="single"
                    required
                    weekStartsOn={1}
                    selected={selected}
                    defaultMonth={selected}
                    disabled={{ before: dayOfIso(today) }}
                    onSelect={day => {
                        patch({ date: isoOfDay(day) })
                        setOpen(false)
                    }}
                />
            </PopoverContent>
        </Popover>
    )
}

type RepeatChoice = `${ManualSchedule['kind']}:${number}`
type RepeatOption = { value: RepeatChoice; label: string }

export function RepeatSelect({ manual, patch, disabled }: PartProps) {
    const t = useTranslations('agent.agentPanelScheduled.picker')
    const weeks = ROUTINE_WEEK_STEPS.includes(manual.everyWeeks) ? ROUTINE_WEEK_STEPS : [...ROUTINE_WEEK_STEPS, manual.everyWeeks]
    const choices: RepeatOption[] = [
        ...ROUTINE_REPEATS.flatMap((kind): RepeatOption[] => (kind === 'weekly' ? weeks.map(count => ({ value: `weekly:${count}`, label: t('repeat.weekly', { count }) })) : [{ value: `${kind}:1`, label: t(`repeat.${kind}`) }])),
        ...(manual.cron && manual.kind === 'custom' ? [{ value: 'custom:1' as const, label: t('repeat.custom') }] : []),
    ]
    const value: RepeatChoice = `${manual.kind}:${manual.kind === 'weekly' ? manual.everyWeeks : 1}`
    return (
        <Select
            value={value}
            disabled={disabled}
            onValueChange={next => {
                const [kind, count] = next.split(':')
                patch({ kind: kind as ManualSchedule['kind'], everyWeeks: Number(count) })
            }}
        >
            <SelectTrigger size="sm" aria-label={t('repeats')} className="text-foreground">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {choices.map(choice => (
                    <SelectItem key={choice.value} value={choice.value}>
                        {choice.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

export function DayOfMonthSelect({ manual, patch, disabled }: PartProps) {
    const t = useTranslations('agent.agentPanelScheduled.picker')
    return (
        <Select value={String(manual.dayOfMonth)} disabled={disabled} onValueChange={day => patch({ dayOfMonth: Number(day) })}>
            <SelectTrigger size="sm" aria-label={t('dayOfMonth')} className="text-foreground tabular-nums">
                <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-64">
                {ROUTINE_MONTH_DAYS.map(day => (
                    <SelectItem key={day} value={String(day)}>
                        {day}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

// An hourly routine only has a minute: the hour of its time is left alone.
export function MinuteSelect({ manual, patch, disabled }: PartProps) {
    const t = useTranslations('agent.agentPanelScheduled.picker')
    const [hour, minute] = manual.time.split(':')
    const minutes = ROUTINE_MINUTES.includes(minute) ? ROUTINE_MINUTES : [...ROUTINE_MINUTES, minute].sort()
    return (
        <Select value={minute} disabled={disabled} onValueChange={next => patch({ time: `${hour}:${next}` })}>
            <SelectTrigger size="sm" aria-label={t('minute')} className="text-foreground tabular-nums">
                <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-64">
                {minutes.map(each => (
                    <SelectItem key={each} value={each}>
                        :{each}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

function useRunLabel(timezone: string) {
    const locale = useLocale()
    return (run: Date) => formatDate(run, locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: timezone || undefined })
}

export function NextRun({ run, timezone, now, className }: { run: Date | null; timezone: string; now: Date; className?: string }) {
    const t = useTranslations('agent.agentPanelScheduled.picker')
    const locale = useLocale()
    const label = useRunLabel(timezone)
    return (
        <span className={cn('flex min-w-0 items-center gap-2 text-xs text-muted-foreground', className)} aria-live="polite">
            <ClockIcon className="size-3.5 shrink-0" />
            <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={run?.toISOString() ?? 'past'} {...MOTION.rise} className={cn('flex min-w-0 flex-1 justify-between gap-3', !run && 'text-destructive')}>
                    {run ? (
                        <>
                            <span className="truncate">{t.rich('nextRun', { date: label(run), strong: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</span>
                            {run.getTime() - now.getTime() < WEEK_MS && <span className="shrink-0 tabular-nums">{shortUntil(run.toISOString(), locale, now)}</span>}
                        </>
                    ) : (
                        t('past')
                    )}
                </motion.span>
            </AnimatePresence>
        </span>
    )
}

export function DescribeField({ onDescribe, onRead, disabled }: { onDescribe: SchedulePickerProps['onDescribe']; onRead: (timing: RoutineTiming) => void; disabled?: boolean }) {
    const t = useTranslations('agent.agentPanelScheduled.picker')
    const [text, setText] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const read = async () => {
        if (!text.trim() || busy) return
        setBusy(true)
        setError(null)
        const result = await onDescribe(text)
        setBusy(false)
        if ('error' in result) return setError(result.error)
        setText('')
        onRead(result.timing)
    }

    return (
        <div className="flex flex-col gap-1.5">
            <div className="relative">
                <span className="pointer-events-none absolute start-2.5 top-1/2 z-10 -translate-y-1/2 text-muted-foreground">{busy ? <Spinner className="size-3.5" /> : <WandSparklesIcon className="size-3.5" />}</span>
                <Input
                    aria-label={t('describe')}
                    aria-invalid={error ? true : undefined}
                    disabled={disabled}
                    value={text}
                    onChange={event => setText(event.target.value)}
                    onKeyDown={event => {
                        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                        event.preventDefault()
                        void read()
                    }}
                    placeholder={t('describePlaceholder')}
                    className="h-8 ps-8 text-sm"
                />
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    )
}
