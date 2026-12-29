'use client'

import { formatNumber } from '@rerun/i18n/format'
import { clippedWhileMoving, MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react'

import { CONTEXT_KIT, DROPDOWN_KIT, type MenuKit } from '@/components/agent/CoworkerMenuItems'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useCan, useCanInSpace } from '@/hooks/useBoxAccess'
import { useSpacePermissionReason } from '@/hooks/useBoxManageReason'
import type { IsoAgent, SpacePublic } from '@/lib/board/types'
import { ChevronDownIcon, EllipsisIcon, Link2, PencilIcon, Trash2Icon, UsersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type BoxDialogKind = 'rename' | 'share' | 'access' | 'delete'

type SidebarBoxSectionProps = {
    box: SpacePublic
    members: IsoAgent[]
    collapsed: boolean
    onToggle: () => void
    onDialog: (kind: BoxDialogKind) => void
    renderTile: (agent: IsoAgent) => ReactNode
    // Dragging the list: the section moves by its header, and lights up while a coworker hovers it.
    drag?: { ref: Ref<HTMLElement>; style: CSSProperties; handle: HTMLAttributes<HTMLDivElement>; dragging: boolean; target: boolean }
}

/** One Box in the Simple view's list: its name and count, the chevron at the end of the row, then its coworkers. Folded, it says how many wait. */
export function SidebarBoxSection({ box, members, collapsed, onToggle, onDialog, renderTile, drag }: SidebarBoxSectionProps) {
    const t = useTranslations('workspaceView.list')
    const tMenu = useTranslations('builder.contextMenu')
    const label = box.name?.trim() || tMenu('untitledBox')
    const locale = useLocale()
    const waiting = members.filter(agent => !agent.disabledAt && agent.status === 'waiting_human').length

    return (
        <section ref={drag?.ref} style={drag?.style} aria-label={label} className={cn('rounded-lg transition-colors', drag?.dragging && 'opacity-40', drag?.target && 'bg-accent/40 ring-1 ring-border')}>
            <ContextMenu>
                <ContextMenuTrigger asChild>
                    <div {...drag?.handle} data-glide-row="" className="group relative flex h-8 items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                        <button type="button" aria-expanded={!collapsed} onClick={onToggle} className="flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-start">
                            <span className="truncate text-xs font-semibold text-foreground/75">{label}</span>
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatNumber(members.length, locale)}</span>
                            <AnimatePresence initial={false}>
                                {collapsed && waiting > 0 && (
                                    <motion.span key="waiting" {...MOTION.fade} className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-attention tabular-nums">
                                        <span aria-hidden className="size-1.5 rounded-full bg-attention" />
                                        <span aria-hidden>{formatNumber(waiting, locale)}</span>
                                        <span className="sr-only">{t('boxWaiting', { count: waiting })}</span>
                                    </motion.span>
                                )}
                            </AnimatePresence>
                            {/* Room for the menu that shows beside the chevron on hover. */}
                            <span className="min-w-6 flex-1" />
                            <ChevronDownIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--motion-fast) ease-standard', collapsed && '-rotate-90 rtl:rotate-90')} />
                        </button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={t('boxMore', { name: label })}
                                    className="absolute top-1 end-7 size-6 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
                                >
                                    <EllipsisIcon className="size-3.5" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" side="right" className="w-auto">
                                <BoxItems boxId={box.id} onDialog={onDialog} kit={DROPDOWN_KIT} />
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                    <BoxItems boxId={box.id} onDialog={onDialog} kit={CONTEXT_KIT} />
                </ContextMenuContent>
            </ContextMenu>
            <AnimatePresence initial={false}>
                {!collapsed && (
                    <motion.div key="members" {...clippedWhileMoving(MOTION.collapse)}>
                        {members.length === 0 ? (
                            <p className="px-2 py-1.5 text-xs text-muted-foreground/60">{t('emptyBox')}</p>
                        ) : (
                            <ul className="space-y-1 pt-0.5">
                                {members.map(agent => (
                                    <li key={agent.id}>{renderTile(agent)}</li>
                                ))}
                            </ul>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </section>
    )
}

// The Box's menu on the board, in the list: rename, who can access it, delete.
function BoxItems({ boxId, onDialog, kit: { Item, Separator } }: { boxId: string; onDialog: (kind: BoxDialogKind) => void; kit: MenuKit }) {
    const tMenu = useTranslations('builder.contextMenu')
    const canManage = useCanInSpace('boxes.delete', boxId)
    const manageReason = useSpacePermissionReason('boxes.delete', boxId)
    const canChangeAccess = useCan('boxes.access')
    const canShare = useCanInSpace('coworkers.share', boxId)
    const shareReason = useSpacePermissionReason('coworkers.share', boxId)
    const createCoworkers = useWorkspaceFeature('createCoworkers')
    const shareLinks = useWorkspaceFeature('shareLinks')
    const reason = canManage ? undefined : manageReason
    return (
        <>
            {createCoworkers && (
                <TooltipDisabledReason reason={reason} side="right" className="flex w-full">
                    <Item disabled={!canManage} onSelect={() => onDialog('rename')} className="w-full gap-2 whitespace-nowrap">
                        <PencilIcon className="size-4" />
                        {tMenu('rename')}
                    </Item>
                </TooltipDisabledReason>
            )}
            {shareLinks && (
                <TooltipDisabledReason reason={canShare ? undefined : shareReason} side="right" className="flex w-full">
                    <Item disabled={!canShare} onSelect={() => onDialog('share')} className="w-full gap-2 whitespace-nowrap">
                        <Link2 className="size-4" />
                        {tMenu('share')}
                    </Item>
                </TooltipDisabledReason>
            )}
            <TooltipDisabledReason reason={canChangeAccess ? undefined : tMenu('boxAccessAdminOnly')} side="right" className="flex w-full">
                <Item disabled={!canChangeAccess} onSelect={() => onDialog('access')} className="w-full gap-2 whitespace-nowrap">
                    <UsersIcon className="size-4" />
                    {tMenu('manageAccess')}
                </Item>
            </TooltipDisabledReason>
            {createCoworkers && (
                <>
                    <Separator />
                    <TooltipDisabledReason reason={reason} side="right" className="flex w-full">
                        <Item variant="destructive" disabled={!canManage} onSelect={() => onDialog('delete')} className="w-full gap-2 whitespace-nowrap">
                            <Trash2Icon className="size-4" />
                            {tMenu('delete')}
                        </Item>
                    </TooltipDisabledReason>
                </>
            )}
        </>
    )
}
