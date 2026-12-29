'use client'

import { DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { flatFolders, folderPath, folderTree, THREAD_FOLDER_DEPTH_MAX as FOLDER_DEPTH_MAX, THREAD_FOLDER_NAME_MAX, totalOf, type ThreadFolder, type ThreadFolderNode } from '@rerun/contracts'
import { useRenameField } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { useIsMobile } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { Fragment, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ChevronRight, EllipsisIcon, FolderIcon, FolderUpIcon, MessageSquareIcon, PencilIcon, PlusIcon, Trash2Icon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type ThreadFoldersModel = {
    folders: ThreadFolder[]
    // The conversations filed directly in a folder, drawn as the list draws its rows.
    rowsOf: (folderId: string) => ReactNode
    onCreate: (parentId: string | null, name: string) => void
    onRename: (id: string, name: string) => void
    onDelete: (id: string) => void
    // A conversation dragged onto a folder, or onto Chats to take it out of its folder.
    onMove: (threadId: string, folderId: string | null) => void
    // A top folder asked for from a conversation's ⋯ menu: its name field opens, then `onDraftDone`.
    draftAtTop?: boolean
    onDraftDone?: () => void
}

// The drop target of Chats: a conversation dropped there leaves its folder.
export const CHATS_DROP = 'drop:chats'
const FOLDER_DROP = 'drop:folder:'
// A sub-folder shown in the list is a target of its own: two targets under one id, and the rail's
// stops answering once the list's unmounts.
const LISTED_FOLDER_DROP = 'drop:listed-folder:'

const folderOfDrop = (target: string | undefined) => {
    for (const prefix of [FOLDER_DROP, LISTED_FOLDER_DROP]) if (target?.startsWith(prefix)) return target.slice(prefix.length)
    return undefined
}

type DraggedThread = { id: string; title: string }

/**
 * Lets a conversation be dragged from the list onto a folder of the rail, or onto Chats. A press
 * that does not move is still a click, so the row opens as before.
 */
export function ThreadsDrag({ model, children }: { model?: ThreadFoldersModel; children: ReactNode }) {
    // The keyboard files a conversation through its ⋯ menu, so dragging is for the pointer alone.
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
    const [dragged, setDragged] = useState<DraggedThread | null>(null)
    // dnd-kit numbers its contexts in render order, which the server and the browser do not share.
    const contextId = useId()
    if (!model) return children

    const start = ({ active }: DragStartEvent) => setDragged(active.data.current as DraggedThread)
    const end = ({ active, over }: DragEndEvent) => {
        setDragged(null)
        const target = over?.id.toString()
        const folderId = folderOfDrop(target)
        if (target === CHATS_DROP) model.onMove(active.id.toString(), null)
        else if (folderId) model.onMove(active.id.toString(), folderId)
    }
    return (
        <DndContext id={contextId} sensors={sensors} collisionDetection={pointerWithin} onDragStart={start} onDragEnd={end} onDragCancel={() => setDragged(null)}>
            {children}
            {typeof document !== 'undefined' &&
                createPortal(
                    <DragOverlay dropAnimation={null}>
                        {dragged && (
                            <div className="flex max-w-60 cursor-grabbing items-center gap-2 rounded-lg bg-popover px-2.5 py-1.5 text-sm font-medium shadow-lg ring-1 ring-border">
                                <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                                <span className="truncate">{dragged.title}</span>
                            </div>
                        )}
                    </DragOverlay>,
                    document.body
                )}
        </DndContext>
    )
}

/** A row of the list that can be dragged onto a folder. Outside `ThreadsDrag` it is the row alone. */
export function DraggableThread({ id, title, disabled, children }: { id: string; title: string; disabled: boolean; children: ReactNode }) {
    const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id, disabled, data: { id, title } satisfies DraggedThread })
    return (
        <div ref={setNodeRef} {...listeners} {...attributes} role={undefined} tabIndex={undefined} aria-disabled={undefined} className={cn(!disabled && 'touch-pan-y', isDragging && 'opacity-40')}>
            {children}
        </div>
    )
}

/**
 * For a menu row that opens a name field: the action runs once the menu has closed. Run at once, the
 * field is focused while the menu still traps the focus, then hands it back to the ⋯ trigger, and the
 * field closes on that blur.
 */
export function useAfterMenuClose() {
    const pending = useRef<(() => void) | null>(null)
    return {
        later: (action: () => void) => () => {
            pending.current = action
        },
        onCloseAutoFocus: (event: Event) => {
            const action = pending.current
            if (!action) return
            pending.current = null
            event.preventDefault()
            action()
        },
    }
}

export function useDropTarget(id: string | undefined) {
    const { setNodeRef, isOver } = useDroppable({ id: id ?? 'drop:none', disabled: !id })
    return { setNode: setNodeRef, over: !!id && isOver }
}

// `parentId` of the folder being created, `null` at the top; `undefined` while none is.
type Drafting = string | null | undefined

function useFolderDraft() {
    const [drafting, setDrafting] = useState<Drafting>(undefined)
    const [renaming, setRenaming] = useState<string | null>(null)
    return { drafting, startDraft: (parentId: string | null) => setDrafting(parentId), endDraft: () => setDrafting(undefined), renaming, setRenaming }
}

const indentOf = (depth: number) => ({ paddingInlineStart: `${0.5 + depth * 0.875}rem` })

function FolderNameField({ name = '', depth, onSubmit, onCancel }: { name?: string; depth: number; onSubmit: (name: string) => void; onCancel: () => void }) {
    const t = useTranslations('agent.agentChatsList.folders')
    const { inputProps } = useRenameField({ name, onSubmit, onCancel })
    return (
        <motion.div {...MOTION.fade} className="flex items-center gap-2 py-1 pe-1" style={indentOf(depth)}>
            <FolderIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <input {...inputProps} aria-label={t('name')} placeholder={t('name')} maxLength={THREAD_FOLDER_NAME_MAX} className="h-7 min-w-0 flex-1 rounded-md bg-background px-2 text-xs ring-1 ring-inset ring-primary outline-none placeholder:text-muted-foreground" />
        </motion.div>
    )
}

function FolderMenu({ node, onNewSub, onRename, onDelete, className }: { node: ThreadFolderNode; onNewSub: () => void; onRename: () => void; onDelete: () => void; className?: string }) {
    const t = useTranslations('agent.agentChatsList.folders')
    const afterClose = useAfterMenuClose()
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button aria-label={t('moreFor', { name: node.name })} variant="ghost" size="icon-xs" className={cn('shrink-0 text-muted-foreground opacity-0 group-hover/folder:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100', className)}>
                    <EllipsisIcon className="size-3.5" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-auto" onCloseAutoFocus={afterClose.onCloseAutoFocus}>
                {node.depth < FOLDER_DEPTH_MAX - 1 && (
                    <DropdownMenuItem onSelect={afterClose.later(onNewSub)}>
                        <PlusIcon />
                        {t('new')}
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={afterClose.later(onRename)}>
                    <PencilIcon />
                    {t('rename')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                    <Trash2Icon />
                    {t('delete')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

function Chevron({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
    return (
        <span
            role="button"
            tabIndex={-1}
            aria-label={label}
            aria-expanded={open}
            onClick={event => {
                event.stopPropagation()
                onToggle()
            }}
            className="-ms-1 flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
        >
            <ChevronRight className={cn('size-3 transition-transform ease-standard duration-(--motion-fast)', open && 'rotate-90')} />
        </span>
    )
}

function FolderRailRow({ node, active, folded, onOpen, onToggle, onNewSub, onRename, onDelete }: { node: ThreadFolderNode; active: boolean; folded: boolean; onOpen: () => void; onToggle: () => void; onNewSub: () => void; onRename: () => void; onDelete: () => void }) {
    const { setNode: setDropNode, over: dropOver } = useDropTarget(`${FOLDER_DROP}${node.id}`)
    return (
        <div className="group/folder relative flex items-center">
            <button ref={setDropNode} type="button" onClick={onOpen} data-glide-row={active ? undefined : ''} aria-current={active ? 'page' : undefined} style={indentOf(node.depth)} className={cn('relative flex w-full items-center gap-2 rounded-md py-1.5 pe-2 text-start text-xs transition-colors', active ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground', dropOver && 'bg-accent text-foreground ring-1 ring-inset ring-border')}>
                {node.children.length > 0 ? <Chevron open={!folded} onToggle={onToggle} label={node.name} /> : <span className="-ms-1 size-4 shrink-0" />}
                <FolderIcon aria-hidden className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{node.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground/70 group-hover/folder:invisible">{folded ? totalOf(node) : node.count}</span>
            </button>
            <FolderMenu node={node} className="absolute end-1" onNewSub={onNewSub} onRename={onRename} onDelete={onDelete} />
        </div>
    )
}

/** The folders as a tree in the rail, under the routines; a conversation dropped on one is filed there. */
export function FolderRailSection({ model, activeId, onOpen }: { model: ThreadFoldersModel; activeId: string | null; onOpen: (id: string) => void }) {
    const t = useTranslations('agent.agentChatsList.folders')
    const draft = useFolderDraft()
    // On a phone the rail is hidden: the list opens that field instead (`FolderDraftLine`).
    const mobile = useIsMobile()
    const topDraft = !mobile && (draft.drafting === null || !!model.draftAtTop)
    const endTopDraft = () => {
        draft.endDraft()
        model.onDraftDone?.()
    }
    const tree = flatFolders(folderTree(model.folders))
    const [folded, setFolded] = useState<Set<string>>(new Set())
    const toggle = (id: string) => setFolded(current => new Set(current.has(id) ? [...current].filter(item => item !== id) : [...current, id]))
    const hidden = (node: ThreadFolderNode) => folderPath(model.folders, node.parentId).some(parent => folded.has(parent.id))

    return (
        <>
            <div className="flex items-center justify-between pe-1 ps-2 pt-3 pb-0.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('title')}</p>
                <Button aria-label={t('new')} variant="ghost" size="icon-xs" className="text-muted-foreground" onClick={() => draft.startDraft(null)}>
                    <PlusIcon className="size-3.5" />
                </Button>
            </div>
            <AnimatePresence initial={false}>
                {tree.map(node =>
                    hidden(node) ? null : (
                        <motion.div key={node.id} {...MOTION.collapse} className="overflow-hidden">
                            {draft.renaming === node.id ? <FolderNameField name={node.name} depth={node.depth} onSubmit={name => (model.onRename(node.id, name), draft.setRenaming(null))} onCancel={() => draft.setRenaming(null)} /> : <FolderRailRow node={node} active={activeId === node.id} folded={folded.has(node.id)} onOpen={() => onOpen(node.id)} onToggle={() => toggle(node.id)} onNewSub={() => draft.startDraft(node.id)} onRename={() => draft.setRenaming(node.id)} onDelete={() => model.onDelete(node.id)} />}
                            {draft.drafting === node.id && <FolderNameField depth={node.depth + 1} onSubmit={name => (model.onCreate(node.id, name), draft.endDraft())} onCancel={draft.endDraft} />}
                        </motion.div>
                    )
                )}
            </AnimatePresence>
            {topDraft && <FolderNameField depth={0} onSubmit={name => (model.onCreate(null, name), endTopDraft())} onCancel={endTopDraft} />}
            {tree.length === 0 && !topDraft && draft.drafting === undefined && (
                <button type="button" onClick={() => draft.startDraft(null)} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs text-muted-foreground hover:text-foreground">
                    <PlusIcon className="size-3.5" />
                    {t('new')}
                </button>
            )}
        </>
    )
}

/** On a phone, where the rail is hidden: the name of a top folder asked for from a conversation's ⋯ menu. */
export function FolderDraftLine({ model }: { model: ThreadFoldersModel }) {
    const mobile = useIsMobile()
    if (!mobile || !model.draftAtTop) return null
    const done = () => model.onDraftDone?.()
    return <FolderNameField depth={0} onSubmit={name => (model.onCreate(null, name), done())} onCancel={done} />
}

/** A folder opened in the list: the way back up, its sub-folders, then its conversations. */
export function FolderView({ model, folderId, onOpen }: { model: ThreadFoldersModel; folderId: string | null; onOpen: (id: string | null) => void }) {
    const t = useTranslations('agent.agentChatsList.folders')
    const draft = useFolderDraft()
    const path = folderPath(model.folders, folderId)
    const current = path.at(-1) ?? null
    const children = flatFolders(folderTree(model.folders)).filter(node => node.parentId === folderId)
    const canNest = path.length < FOLDER_DEPTH_MAX

    return (
        <div className="pb-1">
            <nav aria-label={t('path')} className="flex min-w-0 items-center gap-1 px-2.5 pb-1 pt-2 text-xs">
                {current && (
                    <Button aria-label={t('up')} variant="ghost" size="icon-xs" className="-ms-1 shrink-0 text-muted-foreground" onClick={() => onOpen(current.parentId)}>
                        <FolderUpIcon className="size-3.5" />
                    </Button>
                )}
                {path.map((folder, index) => (
                    <Fragment key={folder.id}>
                        {index > 0 && <ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground/60" />}
                        <button type="button" onClick={() => onOpen(folder.id)} className={cn('min-w-0 truncate', folder.id === folderId ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                            {folder.name}
                        </button>
                    </Fragment>
                ))}
                {canNest && (
                    <Button variant="ghost" size="xs" className="ms-auto h-6 shrink-0 text-muted-foreground" onClick={() => draft.startDraft(folderId)}>
                        <PlusIcon className="size-3.5" />
                        {t('new')}
                    </Button>
                )}
            </nav>
            {draft.drafting !== undefined && <FolderNameField depth={0} onSubmit={name => (model.onCreate(folderId, name), draft.endDraft())} onCancel={draft.endDraft} />}
            {children.map(node => (draft.renaming === node.id ? <FolderNameField key={node.id} name={node.name} depth={0} onSubmit={name => (model.onRename(node.id, name), draft.setRenaming(null))} onCancel={() => draft.setRenaming(null)} /> : <SubFolderRow key={node.id} node={node} onOpen={() => onOpen(node.id)} onRename={() => draft.setRenaming(node.id)} onDelete={() => model.onDelete(node.id)} />))}
            {current && current.count > 0 && model.rowsOf(current.id)}
            {current && current.count === 0 && children.length === 0 && <p className="px-2.5 py-3 text-xs text-muted-foreground">{t('empty')}</p>}
        </div>
    )
}

function SubFolderRow({ node, onOpen, onRename, onDelete }: { node: ThreadFolderNode; onOpen: () => void; onRename: () => void; onDelete: () => void }) {
    const { setNode: setDropNode, over: dropOver } = useDropTarget(`${LISTED_FOLDER_DROP}${node.id}`)
    return (
        <div className="group/folder relative">
            <button ref={setDropNode} type="button" onClick={onOpen} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 pe-9 text-start transition-colors hover:bg-muted/40', dropOver && 'bg-accent ring-1 ring-inset ring-border')}>
                <FolderIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{node.name}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground group-hover/folder:invisible">{totalOf(node)}</span>
                <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60 group-hover/folder:invisible" />
            </button>
            <FolderMenu node={node} className="absolute end-1.5 top-1/2 -translate-y-1/2" onNewSub={onOpen} onRename={onRename} onDelete={onDelete} />
        </div>
    )
}

/** The rows of a conversation's ⋯ menu that file it: every folder, the one it is in ticked, and a new one. */
export function ThreadMoveMenu({ folders, currentId, onMove, onCreate }: { folders: ThreadFolder[]; currentId: string | null; onMove: (folderId: string | null) => void; onCreate: () => void }) {
    const t = useTranslations('agent.agentChatsList.folders')
    const nodes = flatFolders(folderTree(folders))
    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger>
                <FolderIcon />
                {t('moveTo')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 min-w-48 overflow-y-auto">
                {nodes.map(node => (
                    <DropdownMenuCheckboxItem key={node.id} checked={node.id === currentId} onSelect={() => onMove(node.id)}>
                        <span className="flex min-w-0 items-center gap-2" style={{ paddingInlineStart: `${node.depth}rem` }}>
                            <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                            <span className="truncate">{node.name}</span>
                        </span>
                    </DropdownMenuCheckboxItem>
                ))}
                {nodes.length > 0 && <DropdownMenuSeparator />}
                {currentId && (
                    <DropdownMenuItem onSelect={() => onMove(null)}>
                        <FolderUpIcon />
                        {t('takeOut')}
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={onCreate}>
                    <PlusIcon />
                    {t('new')}
                </DropdownMenuItem>
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}
