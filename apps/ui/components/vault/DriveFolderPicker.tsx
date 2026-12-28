'use client'

import { MOTION } from '@rerun/ui/motion'
import { AnimatedSize } from '@rerun/ui/steps'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type ReactNode } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import { ChevronRight, FolderIcon, SearchIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { coveringPick, hitLocation, holdsChosen, type DriveFolderPath, type DriveFolderPick, type DriveFolderPicks } from '@rerun/contracts'

import { useDriveFolderChildren, useDriveFolderSearch, type DriveFolderSource } from './drive-folders'

export type DriveFolderToggle = (pick: DriveFolderPick, on: boolean) => void

function DriveFolderSearchField({ value, onChange, autoFocus }: { value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
    const t = useTranslations('vault.folderScope')
    return (
        <InputGroup>
            <InputGroupAddon>
                <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput value={value} onChange={event => onChange(event.target.value)} placeholder={t('search')} aria-label={t('search')} autoFocus={autoFocus} data-testid="drive-folder-search" />
        </InputGroup>
    )
}

type RowState = { checked: boolean; covered: boolean; partial: boolean }

function rowState(scope: DriveFolderPicks, path: DriveFolderPath): RowState {
    const id = path.at(-1)?.id
    return { checked: scope.some(pick => pick.folderId === id), covered: !!coveringPick(scope, path), partial: holdsChosen(scope, path) }
}

const ROW_HOVER = 'transition-colors ease-standard duration-(--motion-fast) hover:bg-accent/40'

function FolderRow({ name, detail, depth = 0, state, onToggle, expand, open }: { name: string; detail?: string; depth?: number; state: RowState; onToggle: (on: boolean) => void; expand?: () => void; open?: boolean }) {
    const on = state.checked || state.covered
    const live = !state.covered
    return (
        <div className="flex min-w-0 items-center rounded-lg" style={{ paddingInlineStart: depth * 16 }}>
            <span className="flex size-7 shrink-0 items-center justify-center">
                {expand && (
                    <button type="button" onClick={expand} aria-expanded={open} aria-label={name} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/40">
                        <ChevronRight className={cn('size-3.5 transition-transform ease-standard duration-(--motion-fast) rtl:-scale-x-100', open && 'rotate-90 rtl:rotate-90')} />
                    </button>
                )}
            </span>
            <label className={cn('flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-2 ps-2 pe-3', live ? cn('cursor-pointer', ROW_HOVER) : 'cursor-default', on || state.partial ? 'text-foreground' : 'text-muted-foreground')}>
                <Checkbox size="sm" checked={on ? true : state.partial ? 'indeterminate' : false} disabled={state.covered} onCheckedChange={next => onToggle(next === true)} />
                <FolderIcon className="size-4 shrink-0" />
                <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm">{name}</span>
                    {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
                </span>
            </label>
        </div>
    )
}

function Loading() {
    return (
        <div className="flex flex-col gap-1.5 px-2 py-1" aria-busy>
            {[0, 1, 2].map(row => (
                <Skeleton key={row} className="h-8 rounded-lg" />
            ))}
        </div>
    )
}

function Empty({ children }: { children: ReactNode }) {
    return <p className="px-3 py-6 text-center text-sm text-muted-foreground">{children}</p>
}

function SearchResults({ source, query, scope, onToggle }: { source: DriveFolderSource; query: string; scope: DriveFolderPicks; onToggle: DriveFolderToggle }) {
    const t = useTranslations('vault.folderScope')
    const hits = useDriveFolderSearch(source, query)
    if (hits === undefined) return <Loading />
    if (hits === null) return <Empty>{t('failed')}</Empty>
    if (hits.length === 0) return <Empty>{t('noResults')}</Empty>
    return hits.map(hit => (
        <motion.div key={hit.folder.id} {...MOTION.fade}>
            <FolderRow name={hit.folder.name} detail={hitLocation(hit, t(source.top))} state={rowState(scope, hit.path)} onToggle={on => onToggle({ folderId: hit.folder.id, path: hit.path }, on)} />
        </motion.div>
    ))
}

// Folders under My Drive, each opened in place by its chevron, each ticked on its own.
function FolderTree({ source, scope, onToggle }: { source: DriveFolderSource; scope: DriveFolderPicks; onToggle: DriveFolderToggle }) {
    const t = useTranslations('vault.folderScope')
    const { load, childrenOf } = useDriveFolderChildren(source)
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
    useEffect(() => load(null), [load])

    const expand = (id: string) => {
        load(id)
        setOpen(current => {
            const next = new Set(current)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const branch = (parentId: string | null, parentPath: DriveFolderPath): ReactNode => {
        const folders = childrenOf(parentId)
        if (folders === undefined) return <Loading />
        if (folders === null) return <Empty>{t('failed')}</Empty>
        if (folders.length === 0 && parentId === null) return <Empty>{t('empty')}</Empty>
        return folders.map(folder => {
            const path = [...parentPath, { id: folder.id, name: folder.name }]
            const expanded = open.has(folder.id)
            return (
                <div key={folder.id} className="min-w-0">
                    <FolderRow name={folder.name} depth={parentPath.length} state={rowState(scope, path)} onToggle={on => onToggle({ folderId: folder.id, path }, on)} expand={folder.hasChildren ? () => expand(folder.id) : undefined} open={expanded} />
                    <AnimatedSize>{expanded && <div className="flex flex-col gap-0.5 pt-0.5">{branch(folder.id, path)}</div>}</AnimatedSize>
                </div>
            )
        })
    }

    return branch(null, [])
}

// The search, and under it the tree of My Drive until something is typed.
export function DriveFolderBrowser({ source, scope, onToggle, autoFocus, className }: { source: DriveFolderSource; scope: DriveFolderPicks; onToggle: DriveFolderToggle; autoFocus?: boolean; className?: string }) {
    const [query, setQuery] = useState('')
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <DriveFolderSearchField value={query} onChange={setQuery} autoFocus={autoFocus} />
            <div className={cn('flex min-w-0 flex-col gap-0.5', className)}>{query.trim() ? <SearchResults source={source} query={query} scope={scope} onToggle={onToggle} /> : <FolderTree source={source} scope={scope} onToggle={onToggle} />}</div>
        </div>
    )
}
