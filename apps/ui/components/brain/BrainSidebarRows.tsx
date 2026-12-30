'use client'

import type { FileEntry } from '@/app/api/_actions/workspace-file.actions'
import { SHARED_FILE_DRAG_TYPE } from '@/components/brain/editor/file-link'
import type { BrainSelection } from '@/components/brain/selection'
import { joinPath, type SharedFileRef, type SharedFilesTree } from '@/components/brain/useSharedFilesTree'
import { ReadErrorLine } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { ArchiveIcon, ChevronRightIcon, FileIcon, FolderIcon, type LucideIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import type { BrainFileMeta } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

// What only shows on hover stays there on a phone, on a touch screen, and while the row has the keyboard focus.
export const SHOWN_WITHOUT_HOVER = 'max-sm:flex [@media(pointer:coarse)]:flex group-focus-within/row:flex'

export function fileIcon(file: BrainFileMeta): LucideIcon {
    if (file.kind === 'dir') return FolderIcon
    return file.path.toLowerCase().endsWith('.zip') ? ArchiveIcon : FileIcon
}

export function Chevron({ open, className }: { open: boolean; className?: string }) {
    return <ChevronRightIcon className={cn('size-3 transition-transform duration-150', open && 'rotate-90 rtl:-rotate-90', className)} />
}

export function SidebarRow({
    icon: Glyph,
    label,
    active,
    depth = 0,
    leading,
    trailing,
    draggableFile,
    tooltip,
    expanded,
    placeholder,
    fresh,
    onClick,
}: {
    icon: LucideIcon
    label: string
    // The label is a stand-in (an untitled page), drawn fainter.
    placeholder?: boolean
    // Lights up once as it appears.
    fresh?: boolean
    tooltip?: string
    active: boolean
    depth?: number
    leading?: ReactNode
    trailing?: ReactNode
    draggableFile?: SharedFileRef
    expanded?: boolean
    onClick: () => void
}) {
    return (
        <div
            role="button"
            tabIndex={0}
            aria-expanded={expanded}
            onClick={onClick}
            onKeyDown={event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                onClick()
            }}
            draggable={Boolean(draggableFile)}
            onDragStart={
                draggableFile
                    ? event => {
                          event.dataTransfer.setData(SHARED_FILE_DRAG_TYPE, JSON.stringify(draggableFile))
                          event.dataTransfer.effectAllowed = 'copy'
                      }
                    : undefined
            }
            title={tooltip}
            style={{ paddingInlineStart: `${0.5 + depth * 0.875}rem` }}
            className={cn(
                'group/row flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md pe-1.5 text-start text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:h-9',
                active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                fresh && 'animate-[brain-row-fresh_1.2s_ease-out]',
            )}
        >
            {leading}
            <Glyph className="size-3.5 shrink-0" />
            <span className={cn('min-w-0 flex-1 truncate', placeholder && 'text-muted-foreground/60')}>{label}</span>
            {trailing}
        </div>
    )
}

export function SectionHeader({ label, action, active, onClick }: { label: string; action?: ReactNode; active?: boolean; onClick?: () => void }) {
    return (
        <div className="group/section flex h-7 items-center justify-between ps-2 pe-1 pt-3">
            {onClick ? (
                <button type="button" onClick={onClick} className={cn('-ms-1 rounded px-1 text-[11px] font-medium transition-colors hover:bg-accent hover:text-foreground', active ? 'text-foreground' : 'text-muted-foreground/80')}>
                    {label}
                </button>
            ) : (
                <span className="text-[11px] font-medium text-muted-foreground/80">{label}</span>
            )}
            {action && <div className="opacity-0 transition-opacity group-hover/section:opacity-100 has-[[aria-expanded=true]]:opacity-100 has-[[aria-busy=true]]:opacity-100 max-sm:opacity-100">{action}</div>}
        </div>
    )
}

export function Count({ value }: { value: number }) {
    return <span className="min-w-4 text-center text-[11px] tabular-nums text-muted-foreground/70">{value}</span>
}

export function EmptyLine({ children }: { children: ReactNode }) {
    return <p className="px-2 py-1 text-xs text-muted-foreground/70">{children}</p>
}

export function FolderRows({ dir, depth, files, selection, onSelect }: { dir: string; depth: number; files: SharedFilesTree; selection: BrainSelection | null; onSelect: (selection: BrainSelection) => void }) {
    const t = useTranslations('brain.sidebar')
    const entries = files.entriesOf(dir)
    const indent = `${(dir ? 1.5 : 0.5) + depth * 0.875}rem`
    if (!entries && files.errorOf(dir))
        return (
            <div style={{ paddingInlineStart: indent }}>
                <ReadErrorLine onRetry={() => files.retry(dir)} className="py-1" />
            </div>
        )
    if (!entries)
        return (
            <div style={{ paddingInlineStart: indent }} className="flex h-7 items-center">
                <Skeleton className="h-3 w-24" />
            </div>
        )
    if (entries.length === 0) return <p style={{ paddingInlineStart: indent }} className="py-1 text-xs text-muted-foreground/70">{dir ? t('emptyFolder') : t('noFiles')}</p>

    return entries.map(entry => <FileTreeRow key={entry.name} dir={dir} entry={entry} depth={depth} files={files} selection={selection} onSelect={onSelect} />)
}

function FileTreeRow({ dir, entry, depth, files, selection, onSelect }: { dir: string; entry: FileEntry; depth: number; files: SharedFilesTree; selection: BrainSelection | null; onSelect: (selection: BrainSelection) => void }) {
    const t = useTranslations('brain.sidebar')
    const path = joinPath(dir, entry.name)

    if (entry.type !== 'dir') {
        return <SidebarRow icon={FileIcon} label={entry.name} depth={depth} leading={<span className="w-3.5 shrink-0" />} active={selection?.kind === 'file' && selection.path === path} draggableFile={{ path, name: entry.name }} onClick={() => onSelect({ kind: 'file', path })} />
    }

    const open = files.expanded.has(path)
    return (
        <>
            <SidebarRow
                icon={FolderIcon}
                label={entry.name}
                depth={depth}
                active={selection?.kind === 'folder' && selection.path === path}
                leading={
                    <button
                        type="button"
                        aria-label={open ? t('collapse', { name: entry.name }) : t('expand', { name: entry.name })}
                        onClick={event => {
                            event.stopPropagation()
                            files.toggle(path)
                        }}
                        className="-ms-0.5 flex size-4 shrink-0 items-center justify-center rounded hover:bg-foreground/10"
                    >
                        <Chevron open={open} />
                    </button>
                }
                onClick={() => {
                    files.expand(path)
                    onSelect({ kind: 'folder', path })
                }}
            />
            {open && <FolderRows dir={path} depth={depth + 1} files={files} selection={selection} onSelect={onSelect} />}
        </>
    )
}
