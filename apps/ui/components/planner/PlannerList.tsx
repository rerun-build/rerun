import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Checkbox } from '@/components/ui/checkbox'
import { EmptyState } from '@/components/ui/empty-state'
import { Segmented } from '@/components/ui/segmented'
import { CalendarIcon, FileTextIcon, ListTodoIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { localeDirection } from '@rerun/i18n'
import { formatDate, formatNumber, longDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'
import { AssigneeFilter, UNASSIGNED, useAssignees, type Assignees } from './Assignees'
import { PlannerFailure, SearchEntries } from './PlannerControls'
import { PlannerDialog, type Appointment } from './PlannerDialog'
import { entriesFor, groups, plannerDay, taskGroup, type Entry } from './entries'
import type { Planner } from './usePlanner'

type Props = {
    entries: Entry[]
    date: Date
    view: 'tasks' | 'calendar'
    onView: (view: 'tasks' | 'calendar') => void
    onDate: (date: Date) => void
    onNote: (entry: Entry) => void
    planner: Planner
}

function PlannerMonth({ entries, date, onDate }: Pick<Props, 'entries' | 'date' | 'onDate'>) {
    const t = useTranslations('workspace.planner')
    const locale = useLocale()
    const days = new Set(entries.map(entry => entry.day))
    const month = (value: Date) => formatDate(value, locale, { month: 'long', year: 'numeric' })
    return (
        <div className="flex flex-col items-center gap-3">
            <Calendar
                mode="single"
                classNames={{ weekday: 'w-9 text-xs text-muted-foreground font-normal', day: 'size-9 p-0 text-center text-sm', day_button: 'size-9 rounded-lg tabular-nums hover:bg-muted transition-colors focus-visible:ring-2 focus-visible:ring-ring' }}
                required
                dir={localeDirection(locale)}
                month={date}
                onMonthChange={onDate}
                selected={date}
                onSelect={onDate}
                weekStartsOn={1}
                modifiers={{ scheduled: day => days.has(plannerDay(day)) }}
                modifiersClassNames={{ scheduled: 'relative font-semibold after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0.5 after:mx-auto after:size-1 after:rounded-full after:bg-brand aria-selected:after:bg-primary-foreground' }}
                formatters={{
                    formatCaption: month,
                    formatWeekdayName: day => formatDate(day, locale, { weekday: locale === 'ar' ? 'narrow' : 'short' }),
                    formatDay: day => formatNumber(day.getDate(), locale),
                }}
                labels={{
                    labelNav: () => t('calendar'),
                    labelGrid: month,
                    labelNext: () => t('nextMonth'),
                    labelPrevious: () => t('previousMonth'),
                    labelWeekday: day => formatDate(day, locale, { weekday: 'long' }),
                    labelDayButton: day => longDate(day, locale),
                }}
            />
        </div>
    )
}


function EntryRow({ entry, planner, team, onEdit, agenda = false }: {
    team: Assignees
    entry: Entry
    planner: Planner
    onEdit: (entry: Entry) => void
    agenda?: boolean
}) {
    const t = useTranslations('workspace.planner')
    const locale = useLocale()
    const { commit, pending } = planner
    const task = entry.kind === 'task'
    const owner = team.byId.get(entry.assignee_id ?? UNASSIGNED)
    return (
        <li className="flex min-w-0 items-start gap-3 rounded-lg px-2 transition-colors hover:bg-muted/50">
            {task ? (
                <Checkbox
                    size="sm"
                    className="mt-3.5 border-foreground/30 after:absolute after:-inset-2"
                    aria-label={entry.title}
                    checked={entry.done}
                    disabled={pending}
                    onCheckedChange={() => void commit({ action: 'update', entry, fields: { done: !entry.done } })}
                />
            ) : entry.kind === 'event' ? (
                <CalendarIcon className="mt-3.5 size-4 shrink-0 text-brand-text" />
            ) : (
                <FileTextIcon className="mt-3.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <button type="button" className="flex min-w-0 flex-1 items-start gap-3 py-3 text-start" onClick={() => onEdit(entry)} disabled={pending}>
                <span className="min-w-0 flex-1">
                    <span className={cn('line-clamp-2 text-sm font-medium wrap-anywhere', entry.done && 'text-muted-foreground line-through')}>{entry.title}</span>
                    {agenda ? (
                        <span className="mt-1 block truncate text-xs text-muted-foreground">{task && entry.assignee_id && owner ? owner.label : t(entry.kind)}</span>
                    ) : entry.body && (
                        <span className="mt-1 block truncate text-xs text-muted-foreground">{entry.body}</span>
                    )}
                </span>
                {!agenda && owner && (
                    <span title={owner.label} className="flex h-5 shrink-0 items-center gap-1.5 text-xs text-muted-foreground @4xl/page:w-28">
                        <span aria-hidden className="flex size-5 items-center justify-center">{owner.icon}</span>
                        <span className="sr-only @4xl/page:not-sr-only @4xl/page:truncate">{owner.shortLabel}</span>
                    </span>
                )}
                {!agenda && entry.day && (
                    <time dateTime={entry.day} className={cn('mt-0.5 flex shrink-0 items-center justify-end gap-1.5 text-xs text-muted-foreground @md/page:w-20', !entry.done && entry.day < plannerDay(new Date()) && 'text-warning')}>
                        <CalendarIcon className="hidden size-3.5 @md/page:block" />
                        {formatDate(entry.day + 'T12:00', locale, { day: 'numeric', month: 'short' })}
                    </time>
                )}
                {!agenda && !entry.day && <span aria-hidden className="hidden w-20 @md/page:block" />}
            </button>
        </li>
    )
}

export function PlannerList({ entries, date, onDate, onNote, planner, view, onView }: Props) {
    const t = useTranslations('workspace.planner')
    const locale = useLocale()
    const [search, setSearch] = useState('')
    const [filter, setFilter] = useState<string[]>([])
    const team = useAssignees()
    const [item, setItem] = useState<Appointment | null>(null)
    const selected = plannerDay(date)
    const today = plannerDay(new Date())
    const active = filter.filter(id => team.byId.has(id))
    const tasks = useMemo(() => entriesFor(entries, 'tasks', today, search, locale), [entries, today, search, locale])
    const visible = active.length ? tasks.filter(task => active.includes(task.assignee_id ?? UNASSIGNED)) : tasks
    const agenda = useMemo(() => entriesFor(entries, 'calendar', selected, '', locale), [entries, selected, locale])

    function edit(original: Entry | null, kind: Entry['kind'], day: string | null) {
        planner.clearFailure()
        if (kind === 'note') {
            if (original) onNote(original)
            return
        }
        setItem({ original, kind, day })
    }

    function rows(items: Entry[], agenda = false) {
        return (
            <ul className="-mx-2">
                {items.map(entry => <EntryRow key={entry.id} entry={entry} planner={planner} team={team} onEdit={entry => edit(entry, entry.kind, entry.day)} agenda={agenda} />)}
            </ul>
        )
    }

    return (
        <>
            {!item && <PlannerFailure failure={planner.failure} />}
            <Segmented
                label={t('title')}
                className="mx-4 mt-4 w-auto shrink-0 @3xl/page:hidden"
                options={[{ value: 'tasks', label: t('tasks') }, { value: 'calendar', label: t('calendar') }]}
                value={view}
                onChange={onView}
            />
            <div className="flex min-h-0 flex-1">
                <section className={cn('min-w-0 flex-1 overflow-y-auto @3xl/page:block', view !== 'tasks' && 'hidden')}>
                    <div className="mx-auto max-w-3xl px-5 pb-10 @lg/page:px-8">
                        <div className="sticky top-0 z-10 space-y-4 bg-background pt-5 pb-3 @lg/page:pt-7">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="text-xl font-semibold tracking-tight">{t('tasks')}</h2>
                                <Button size="sm" disabled={planner.pending} onClick={() => edit(null, 'task', null)}>
                                    <PlusIcon className="size-4" />{t('newTask')}
                                </Button>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="min-w-0 flex-1">
                                    <SearchEntries label={t('searchTasks')} value={search} onChange={setSearch} />
                                </div>
                                <AssigneeFilter team={team} values={active} onChange={setFilter} />
                            </div>
                        </div>
                        {visible.length === 0 && <EmptyState icon={ListTodoIcon} title={search.trim() || active.length ? t('noResults') : t('emptyTasks')} />}
                        {groups.map(group => {
                            const members = visible.filter(task => taskGroup(task, today) === group)
                            if (!members.length) return null
                            return (
                                <section key={group} className="mt-4 mb-6">
                                    <h3 className="mb-1 flex items-baseline gap-2 border-b pb-2 text-sm font-semibold">
                                        <span className={cn(group === 'overdue' && 'text-warning')}>{t(group)}</span>
                                        <span className="text-xs font-normal tabular-nums text-muted-foreground">{formatNumber(members.length, locale)}</span>
                                    </h3>
                                    {rows(members)}
                                </section>
                            )
                        })}
                    </div>
                </section>
                <section className={cn('min-w-0 flex-1 overflow-y-auto @3xl/page:block @3xl/page:w-80 @3xl/page:flex-none @3xl/page:border-s @3xl/page:bg-muted/15 @5xl/page:w-88', view !== 'calendar' && 'hidden')}>
                    <div className="mx-auto max-w-md px-5 py-5 @lg/page:px-6 @lg/page:py-7">
                        <div className="mb-5 flex items-center justify-between gap-2">
                            <h2 className="text-base font-semibold">{t('calendar')}</h2>
                            <Button size="sm" variant="outline" onClick={() => onDate(new Date())}>{t('today')}</Button>
                        </div>
                        <PlannerMonth entries={entries} date={date} onDate={onDate} />
                        <div className="mt-6 border-t pt-5">
                            <h3 className="mb-1 text-sm font-semibold">{longDate(date, locale)}</h3>
                            {agenda.length ? rows(agenda, true) : <p className="py-3 text-sm text-muted-foreground">{t('emptyDay')}</p>}
                            <Button variant="outline" size="sm" className="mt-3 w-full" disabled={planner.pending} onClick={() => edit(null, 'event', selected)}>
                                <PlusIcon className="size-4" />{t('newEvent')}
                            </Button>
                        </div>
                    </div>
                </section>
            </div>
            {item && (
                <PlannerDialog
                    item={item}
                    team={team}
                    planner={planner}
                    onClose={savedDay => {
                        planner.clearFailure()
                        setItem(null)
                        if (savedDay !== undefined && !item.original) setSearch('')
                        if (savedDay !== undefined && !item.original && item.kind === 'task') setFilter([])
                        if (savedDay && savedDay !== item.original?.day) onDate(new Date(savedDay + 'T12:00'))
                    }}
                />
            )}
        </>
    )
}
