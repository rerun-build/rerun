'use client'

import { useTranslations } from 'next-intl'
import { useMemo, useState, type ReactNode } from 'react'

import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Progress } from '@/components/ui/progress'
import { AlertTriangleIcon, ArrowDownIcon, ArrowUpIcon, CheckIcon, SearchIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { CostValue, LiveDot, type Labelled, type UsageFormat, type UsageLabels } from './usage-directory'
import { isUnpriced, sortRows, type Group, type SortKey, type Totals, type UsageRow } from './usage-model'

export function Section({ title, actions, children, className }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
    return (
        <section className={cn('min-w-0', className)}>
            <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{title}</h3>
                {actions}
            </div>
            {children}
        </section>
    )
}

// Tiles and tables sit on the grey surface of the Settings lists instead of a framed card.
const SURFACE = 'rounded-xl bg-muted/50'

function Delta({ now, before }: { now: number; before: number }) {
    const t = useTranslations('usage.figures')
    if (before === 0) return null
    const change = (now - before) / before
    if (Math.abs(change) < 0.005) return <span>{t('same')}</span>
    const up = change > 0
    const Arrow = up ? ArrowUpIcon : ArrowDownIcon
    return (
        <span>
            {t.rich('vsBefore', {
                percent: Math.round(Math.abs(change * 100)),
                change: chunks => (
                    <span className={cn('font-medium whitespace-nowrap tabular-nums', up ? 'text-warning' : 'text-success')}>
                        <Arrow className="me-0.5 inline size-3 align-[-0.1em]" />
                        {chunks}
                    </span>
                ),
            })}
        </span>
    )
}

// The figure carries its noun ("774 runs"), so the big text reads without the small one.
function Figure({ figure, detail }: { figure: ReactNode; detail: ReactNode }) {
    return (
        <div className={cn('min-w-0 p-3 @md:p-3.5', SURFACE)}>
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-sm text-muted-foreground">{figure}</p>
            <div className="mt-1 text-xs text-pretty text-muted-foreground">{detail}</div>
        </div>
    )
}

const bigFigure = (chunks: ReactNode) => <span className="text-xl font-semibold tracking-tight text-foreground tabular-nums @md:text-2xl">{chunks}</span>

// Spend is the chart's own header: the row keeps what the chart does not say.
export function KpiRow({ totals, previous, format }: { totals: Totals; previous: Totals; format: UsageFormat }) {
    const t = useTranslations('usage.figures')
    return (
        <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
            <Figure figure={t.rich('runs', { count: totals.runs, countText: format.count(totals.runs), n: bigFigure })} detail={<Delta now={totals.runs} before={previous.runs} />} />
            <Figure figure={t.rich('tokens', { tokens: format.tokens(totals.input + totals.output), n: bigFigure })} detail={t('tokensSplit', { input: format.tokens(totals.input), output: format.tokens(totals.output) })} />
            <Figure figure={t.rich('unpriced', { count: totals.unpriced, countText: format.count(totals.unpriced), n: bigFigure })} detail={t('unpricedDetail')} />
            <Figure figure={t.rich('unattributed', { count: totals.unattributed, countText: format.count(totals.unattributed), n: bigFigure })} detail={t('unattributedDetail')} />
        </div>
    )
}

const share = (value: number, max: number) => (max > 0 ? (value / max) * 100 : 0)

// A ranking filters the whole page on a click: a picked line turns white with a check.
export function RankedList({ title, groups, labelOf, metric, onPick, picked, format }: { title: string; groups: Group[]; labelOf: (key: string) => Labelled; metric: 'cost' | 'tokens'; onPick: (key: string) => void; picked: string[]; format: UsageFormat }) {
    const t = useTranslations('usage')
    const valueOf = (group: Group) => (metric === 'cost' ? group.cost : group.input + group.output)
    const max = Math.max(...groups.map(valueOf), 0)
    return (
        <section className={cn('min-w-0 p-2', SURFACE)}>
            <h4 className="px-1.5 pt-1 pb-2 text-sm font-medium">{title}</h4>
            {groups.length === 0 ? (
                <p className="px-1.5 py-2 text-sm text-muted-foreground">{t('empty.short')}</p>
            ) : (
                <ul className="flex flex-col gap-0.5">
                    {groups.map(group => {
                        const row = labelOf(group.key)
                        const on = picked.includes(group.key)
                        return (
                            <li key={group.key}>
                                <button
                                    type="button"
                                    onClick={() => onPick(group.key)}
                                    aria-pressed={on}
                                    className={cn('flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-start transition-colors duration-(--motion-fast) ease-standard hover:bg-background/70', on && 'bg-background shadow-xs ring-1 ring-border/60 hover:bg-background')}
                                >
                                    {row.leading}
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-baseline justify-between gap-2 text-sm">
                                            <span className="flex min-w-0 items-center gap-1.5">
                                                <span className="truncate">{row.label}</span>
                                                {on && <CheckIcon className="size-3.5 shrink-0 text-foreground" />}
                                            </span>
                                            {metric === 'cost' && !group.priced ? group.unpriced > 0 ? <CostValue micros={null} /> : <span className="shrink-0 text-muted-foreground">-</span> : <span className="shrink-0 tabular-nums">{metric === 'cost' ? format.usd(group.cost) : format.tokens(group.input + group.output)}</span>}
                                        </div>
                                        <div className="mt-1.5 flex items-center gap-2">
                                            <Progress value={share(valueOf(group), max)} size="sm" />
                                            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{t('runsCount', { count: group.runs, countText: format.count(group.runs) })}</span>
                                        </div>
                                    </div>
                                </button>
                            </li>
                        )
                    })}
                </ul>
            )}
        </section>
    )
}

export function CoverageNote({ totals }: { totals: Totals }) {
    const t = useTranslations('usage.coverage')
    if (totals.unpriced === 0 && totals.unattributed === 0) return null
    return (
        <p className="flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>
                {totals.unpriced > 0 && t('unpriced', { count: totals.unpriced })} {totals.unattributed > 0 && t('unattributed', { count: totals.unattributed })}
            </span>
        </p>
    )
}

// A run with no cost: still running, ended before it reached the model, or on a model Rerun cannot price.
function RunCost({ row, className }: { row: UsageRow; className?: string }) {
    if (row.costMicros !== null || isUnpriced(row)) return <CostValue micros={row.costMicros} className={className} />
    return <span className={cn('text-muted-foreground', className)}>-</span>
}

function SortHead({ label, sortKey, sort, onSort, end }: { label: string; sortKey: SortKey; sort: { key: SortKey; desc: boolean }; onSort: (key: SortKey) => void; end?: boolean }) {
    const active = sort.key === sortKey
    const Arrow = sort.desc ? ArrowDownIcon : ArrowUpIcon
    return (
        <button type="button" onClick={() => onSort(sortKey)} className={cn('flex items-center gap-0.5 hover:text-foreground', end && 'justify-end', active && 'text-foreground')}>
            {label}
            {active && <Arrow className="size-3" />}
        </button>
    )
}

const PAGE = 15
const GRID = 'grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_4rem_4rem_4rem_5rem]'

export function RunsTable({ rows, now, labels, format }: { rows: UsageRow[]; now: number; labels: UsageLabels; format: UsageFormat }) {
    const t = useTranslations('usage.runs')
    const [query, setQuery] = useState('')
    const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'when', desc: true })
    const [shown, setShown] = useState(PAGE)
    const matching = useMemo(() => {
        const needle = query.trim().toLowerCase()
        const filtered = needle ? rows.filter(row => [labels.coworkerName(row.coworkerId), labels.modelName(row.modelKey), labels.starter(row.starterKey, row, true).label].some(text => text.toLowerCase().includes(needle))) : rows
        return sortRows(filtered, sort.key, sort.desc)
    }, [rows, query, sort, labels])
    const onSort = (key: SortKey) => setSort(prev => ({ key, desc: prev.key === key ? !prev.desc : true }))
    const when = (row: UsageRow) => (row.running ? <LiveDot label={t('running')} /> : format.ago(row.startedAt, now))

    return (
        <Section
            title={
                <span>
                    {t('title')} <span className="font-normal text-muted-foreground tabular-nums">{format.count(matching.length)}</span>
                </span>
            }
            actions={
                <InputGroup className="h-8 w-full @sm:w-56">
                    <InputGroupAddon>
                        <SearchIcon />
                    </InputGroupAddon>
                    <InputGroupInput value={query} onChange={event => setQuery(event.target.value)} placeholder={t('search')} />
                </InputGroup>
            }
        >
            <div className={cn('@container min-w-0 overflow-hidden', SURFACE)}>
                <div className={cn('hidden gap-3 px-3 pt-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground @2xl:grid', GRID)}>
                    <SortHead label={t('when')} sortKey="when" sort={sort} onSort={onSort} />
                    <span>{t('coworker')}</span>
                    <span>{t('startedBy')}</span>
                    <span>{t('model')}</span>
                    <SortHead label={t('input')} sortKey="input" sort={sort} onSort={onSort} end />
                    <SortHead label={t('cached')} sortKey="cached" sort={sort} onSort={onSort} end />
                    <SortHead label={t('output')} sortKey="output" sort={sort} onSort={onSort} end />
                    <SortHead label={t('cost')} sortKey="cost" sort={sort} onSort={onSort} end />
                </div>
                <ul>
                    {matching.slice(0, shown).map((row, index) => {
                        const starter = labels.starter(row.starterKey, row, true)
                        const starterCell = (
                            <span className={cn('flex min-w-0 items-center gap-1.5', row.starterKind !== 'person' && 'text-muted-foreground')}>
                                {starter.leadingSmall}
                                <span className="truncate">{starter.label}</span>
                            </span>
                        )
                        const model = labels.model(row.modelKey, row.provider)
                        return (
                            <li key={row.id} className={cn('relative px-3 py-2 text-sm', row.running && 'bg-success/5')}>
                                {index > 0 && <span aria-hidden className="absolute inset-x-3 top-0 h-px bg-border/60 @max-2xl:start-12" />}
                                <div className={cn('hidden items-center gap-3 @2xl:grid', GRID)}>
                                    <span className="text-xs text-muted-foreground tabular-nums">{when(row)}</span>
                                    <span className="flex min-w-0 items-center gap-2">
                                        {labels.coworkerFace(row.coworkerId, 22)}
                                        <span className="truncate">{labels.coworkerName(row.coworkerId)}</span>
                                    </span>
                                    {starterCell}
                                    <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                                        {model.leadingSmall}
                                        <span className="truncate">{model.label}</span>
                                    </span>
                                    <span className="text-end text-xs tabular-nums">{format.tokens(row.inputTokens)}</span>
                                    <span className={cn('text-end text-xs tabular-nums', !row.cachedInputTokens && 'text-muted-foreground')}>{format.tokens(row.cachedInputTokens)}</span>
                                    <span className="text-end text-xs tabular-nums">{format.tokens(row.outputTokens)}</span>
                                    <RunCost row={row} className="justify-self-end text-xs" />
                                </div>
                                <div className="flex items-start gap-2.5 @2xl:hidden">
                                    {labels.coworkerFace(row.coworkerId, 28)}
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="truncate font-medium">{labels.coworkerName(row.coworkerId)}</span>
                                            <RunCost row={row} className="shrink-0 text-xs" />
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                            {starterCell}
                                            <span className="shrink-0">·</span>
                                            <span className="tabular-nums">{format.tokenSplit(row)}</span>
                                        </div>
                                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                            <span className="flex min-w-0 items-center gap-1.5">
                                                {model.leadingSmall}
                                                <span className="truncate">{model.label}</span>
                                            </span>
                                            <span className="shrink-0">{when(row)}</span>
                                        </div>
                                    </div>
                                </div>
                            </li>
                        )
                    })}
                    {matching.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted-foreground">{t('none')}</li>}
                </ul>
                {matching.length > shown && (
                    <button type="button" onClick={() => setShown(count => count + PAGE)} className="relative w-full px-3 py-2.5 text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:text-foreground">
                        <span aria-hidden className="absolute inset-x-3 top-0 h-px bg-border/60" />
                        {t('more', { count: Math.min(PAGE, matching.length - shown) })}
                    </button>
                )}
            </div>
        </Section>
    )
}
