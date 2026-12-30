'use client'

import { EditableCell } from '@/components/data/EditableCell'
import { KIND_ICONS } from '@/components/data/FriendlyCell'
import { EmailVerdictBadge } from '@/components/data/sources/EmailVerdictBadge'
import { RowSourcesCell } from '@/components/data/sources/RowSourcesCell'
import type { RowSources } from '@/components/data/sources/table-sources'
import { Checkbox } from '@/components/ui/checkbox'
import { columnLabel, isNumericKind, rowCurrency, type FriendlyColumn } from '@/lib/data/friendly-columns'
import { ArrowDownIcon, ArrowUpIcon, DatabaseIcon, PanelRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { clampColumnWidth, TABLE_VIEW_COLUMN_WIDTH } from '@rerun/contracts'
import type { CellContext } from '@rerun/ui/chat'
import { type Table } from '@tanstack/react-table'
import { useTranslations } from 'next-intl'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'

export type DbRow = Record<string, unknown>

export function rowKey(row: DbRow): string | null {
    const value = row.__rowid
    return value === undefined || value === null ? null : String(value)
}

type DataBrowserTableProps = {
    table: Table<DbRow>
    /** The friendly reading of every column, by column name. */
    friendly: Map<string, FriendlyColumn>
    canSelectRows: boolean
    allPageSelected: boolean
    selectedRowIds: Set<string>
    onToggleRow: (key: string) => void
    onToggleAllPage: () => void
    /** Column name to display format, from the active view. */
    formats?: Record<string, string>
    cellContext: CellContext
    /** Absent when the viewer only reads. */
    onEditCell?: (row: DbRow, column: string, text: string) => Promise<boolean>
    /** Where each row's paid data came from, when the database can tell. */
    sourcesOf?: (row: DbRow) => RowSources | null
    /** Adds the Sources column at the end. It is not a column of the table: never sorted, never saved in a view. */
    showSources?: boolean
    onOpenSources?: (row: DbRow) => void
    /** Opens the sheet of a row, with its fields and its files, from a button at the end of its first cell. */
    onOpenRow?: (row: DbRow) => void
    /** Width in pixels of the columns given one, by column name; the others size themselves. */
    widths?: Record<string, number>
    /** While the edge of a header is dragged. */
    onResize?: (column: string, width: number) => void
    /** When it is let go, or double-clicked back to its own size (undefined). */
    onResizeEnd?: (column: string, width: number | undefined) => void
}

const NO_WIDTHS: Record<string, number> = {}

const fixedWidth = (width: number | undefined): CSSProperties | undefined => (width === undefined ? undefined : { width, minWidth: width, maxWidth: width })

export function DataBrowserTable({
    table,
    friendly,
    canSelectRows,
    allPageSelected,
    selectedRowIds,
    onToggleRow,
    onToggleAllPage,
    formats = {},
    cellContext,
    onEditCell,
    sourcesOf,
    showSources = false,
    onOpenSources,
    onOpenRow,
    widths = NO_WIDTHS,
    onResize,
    onResizeEnd,
}: DataBrowserTableProps) {
    const t = useTranslations('data.table')
    const selecting = selectedRowIds.size > 0
    const columnOf = (id: string): FriendlyColumn => friendly.get(id) ?? { key: id, label: columnLabel(id), kind: 'text' }
    const gutter = 'w-8 min-w-8 border-b border-border/70 ps-3 pe-1'
    const firstColumnPadding = canSelectRows ? undefined : 'ps-4 @3xl:ps-2'
    // A full-width table shares the space left over between its columns, past their max-width: once
    // every column has a width, it stops at their sum so each one draws the width it was given.
    const sizesEveryColumn = table.getVisibleLeafColumns().every(column => widths[column.id] !== undefined)

    return (
        <table className={cn('border-collapse text-[13px]', sizesEveryColumn ? 'w-max' : 'w-full min-w-max')}>
            <thead className="sticky top-0 z-20 bg-background">
                {table.getHeaderGroups().map(headerGroup => (
                    <tr key={headerGroup.id}>
                        {canSelectRows && (
                            <th className={cn(gutter, 'h-9 border-border')}>
                                <span className={cn('flex transition-opacity', selecting || allPageSelected ? 'opacity-100' : 'opacity-0 hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100')}>
                                    <Checkbox size="sm" checked={allPageSelected} onCheckedChange={onToggleAllPage} aria-label={t('selectAllRows')} />
                                </span>
                            </th>
                        )}
                        {headerGroup.headers.map((header, index) => {
                            const column = columnOf(header.column.id)
                            const Icon = KIND_ICONS[column.kind]
                            const sorted = header.column.getIsSorted()
                            const width = widths[column.key]
                            return (
                                <th
                                    key={header.id}
                                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                                    style={fixedWidth(width)}
                                    className={cn(
                                        'relative h-9 border-b border-border px-2 text-start font-normal whitespace-nowrap text-muted-foreground',
                                        index > 0 && 'border-s border-border/70',
                                        index === 0 && firstColumnPadding,
                                        width !== undefined && 'overflow-hidden',
                                    )}
                                >
                                    <button
                                        type="button"
                                        onClick={header.column.getToggleSortingHandler()}
                                        className={cn('inline-flex w-full items-center gap-1.5 hover:text-foreground', isNumericKind(column.kind) && !formats[column.key] && 'justify-end')}
                                    >
                                        <Icon className="size-3.5 shrink-0 opacity-70" />
                                        <span className={cn('truncate', sorted && 'text-foreground')}>{column.label}</span>
                                        {sorted === 'asc' && <ArrowUpIcon className="size-3 text-foreground" />}
                                        {sorted === 'desc' && <ArrowDownIcon className="size-3 text-foreground" />}
                                    </button>
                                    {onResize && onResizeEnd && (
                                        <ColumnResizeHandle
                                            label={t('resizeColumn', { column: column.label })}
                                            width={width}
                                            onResize={next => onResize(column.key, next)}
                                            onResizeEnd={next => onResizeEnd(column.key, next)}
                                        />
                                    )}
                                </th>
                            )
                        })}
                        {showSources && (
                            <th className="h-9 w-0 border-b border-s border-border border-s-border/70 px-2 text-start font-normal whitespace-nowrap text-muted-foreground">
                                <span className="inline-flex items-center gap-1.5">
                                    <DatabaseIcon className="size-3.5 shrink-0 opacity-70" />
                                    {t('sources')}
                                </span>
                            </th>
                        )}
                    </tr>
                ))}
            </thead>
            <tbody>
                {table.getRowModel().rows.map(row => {
                    const key = rowKey(row.original)
                    const checked = key !== null && selectedRowIds.has(key)
                    const currency = rowCurrency(row.original)
                    const sources = sourcesOf?.(row.original) ?? null
                    return (
                        <tr key={row.id} className={cn('group', checked ? 'bg-accent/50' : 'hover:bg-accent/40')}>
                            {canSelectRows && (
                                <td className={cn(gutter, 'h-9')}>
                                    {key !== null && (
                                        <span
                                            className={cn(
                                                'flex transition-opacity',
                                                selecting ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100',
                                            )}
                                        >
                                            <Checkbox size="sm" checked={checked} onCheckedChange={() => onToggleRow(key)} aria-label={t('selectRow')} />
                                        </span>
                                    )}
                                </td>
                            )}
                            {row.getVisibleCells().map((cell, index) => {
                                const column = columnOf(cell.column.id)
                                const verdict = sources?.cells[column.key]?.verdict
                                const shared = {
                                    value: cell.getValue(),
                                    column,
                                    format: formats[column.key],
                                    context: cellContext,
                                    currency,
                                    adornment: verdict && <EmailVerdictBadge status={verdict} className="shrink-0" />,
                                }
                                const width = widths[column.key]
                                return (
                                    <td
                                        key={cell.id}
                                        style={fixedWidth(width)}
                                        className={cn(
                                            'h-9 border-b border-border/70 px-2',
                                            index === 0 ? cn(firstColumnPadding, 'relative') : 'border-s',
                                            width === undefined && (index === 0 ? 'max-w-64' : 'max-w-72'),
                                        )}
                                    >
                                        <EditableCell {...shared} fillsWidth={width !== undefined} onCommit={key !== null && onEditCell ? text => onEditCell(row.original, column.key, text) : undefined} />
                                        {index === 0 && key !== null && onOpenRow && (
                                            <button
                                                type="button"
                                                onClick={() => onOpenRow(row.original)}
                                                aria-label={t('openRow')}
                                                title={t('openRow')}
                                                className="absolute end-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md border border-border bg-background text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                                            >
                                                <PanelRightIcon className="size-3.5" />
                                            </button>
                                        )}
                                    </td>
                                )
                            })}
                            {showSources && (
                                <td className="h-9 border-b border-s border-border/70 px-2">
                                    {sources && onOpenSources && <RowSourcesCell sources={sources.sources} onOpen={() => onOpenSources(row.original)} />}
                                </td>
                            )}
                        </tr>
                    )
                })}
            </tbody>
        </table>
    )
}

const KEY_STEP = 16

type ColumnResizeHandleProps = {
    label: string
    /** The saved width, undefined while the column sizes itself. */
    width: number | undefined
    onResize: (width: number) => void
    onResizeEnd: (width: number | undefined) => void
}

// Hand-rolled rather than TanStack's resize handler, which starts from its 150px default: a column
// that sizes itself has to start from the width it really has on screen.
function ColumnResizeHandle({ label, width, onResize, onResizeEnd }: ColumnResizeHandleProps) {
    const drag = useRef<{ startX: number; startWidth: number; width: number; sign: number } | null>(null)
    const [dragging, setDragging] = useState(false)

    const headerOf = (handle: HTMLElement) => handle.closest('th') ?? handle
    const towardsEnd = (handle: HTMLElement) => (getComputedStyle(handle).direction === 'rtl' ? -1 : 1)

    const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startWidth = width ?? headerOf(event.currentTarget).getBoundingClientRect().width
        drag.current = { startX: event.clientX, startWidth, width: startWidth, sign: towardsEnd(event.currentTarget) }
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
    }

    const onPointerMove = (event: PointerEvent<HTMLSpanElement>) => {
        const current = drag.current
        if (!current) return
        const wanted = current.startWidth + current.sign * (event.clientX - current.startX)
        // A column that sizes itself below the minimum (a short id) would only grow when dragged narrower.
        if (wanted < current.startWidth && current.startWidth <= TABLE_VIEW_COLUMN_WIDTH.min) return
        const next = clampColumnWidth(wanted)
        if (next === current.width) return
        current.width = next
        onResize(next)
    }

    const endDrag = () => {
        const current = drag.current
        drag.current = null
        setDragging(false)
        if (current && current.width !== current.startWidth) onResizeEnd(current.width)
    }

    const arrowStep = (event: KeyboardEvent<HTMLSpanElement>) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return 0
        return (event.key === 'ArrowRight' ? 1 : -1) * towardsEnd(event.currentTarget) * KEY_STEP
    }

    return (
        <span
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuemin={TABLE_VIEW_COLUMN_WIDTH.min}
            aria-valuemax={TABLE_VIEW_COLUMN_WIDTH.max}
            aria-valuenow={width}
            tabIndex={0}
            onClick={event => event.stopPropagation()}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={event => {
                event.stopPropagation()
                if (width !== undefined) onResizeEnd(undefined)
            }}
            onKeyDown={event => {
                const step = arrowStep(event)
                if (!step) return
                event.preventDefault()
                const start = width ?? headerOf(event.currentTarget).getBoundingClientRect().width
                if (step < 0 && start <= TABLE_VIEW_COLUMN_WIDTH.min) return
                onResize(clampColumnWidth(start + step))
            }}
            onKeyUp={event => {
                if (arrowStep(event) && width !== undefined) onResizeEnd(width)
            }}
            className="group/resize absolute inset-y-0 end-0 z-10 flex w-2 cursor-col-resize [@media(pointer:coarse)]:w-4 touch-none justify-end outline-none select-none"
        >
            <span
                className={cn(
                    'h-full w-px transition-colors group-hover/resize:bg-foreground/40 group-focus-visible/resize:bg-ring [@media(hover:none)]:bg-border',
                    dragging && 'bg-foreground/40 [@media(hover:none)]:bg-foreground/40',
                )}
            />
        </span>
    )
}
