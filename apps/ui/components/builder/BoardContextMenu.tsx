'use client'

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CONTEXT_KIT, CoworkerMenuItems, useCoworkerMenu } from '@/components/agent/CoworkerMenuItems'
import { BoxAccessDialog } from '@/components/dialogs/BoxAccessDialog'
import { DeleteSpaceDialog } from '@/components/dialogs/DeleteSpaceDialog'
import { RenameBoxDialog } from '@/components/dialogs/RenameBoxDialog'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useBoxViewer, useCanManageSpace } from '@/hooks/useBoxAccess'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { CirclePlusIcon, PencilIcon, Trash2Icon, UsersIcon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'
import { useIsWorkspaceAdmin } from '@/supabase/session/SessionProvider'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

// A menu entry the caller sees but may not use: disabled, with the reason on hover.
function Forbidden({ reason, children }: { reason: string | undefined; children: ReactNode }) {
    if (!reason) return <>{children}</>
    return (
        <TooltipDisabledReason reason={reason} side="right" className="flex w-full">
            {children}
        </TooltipDisabledReason>
    )
}

export type BoardContextTarget = { kind: 'agent'; id: string } | { kind: 'space'; id: string }

type BoardContextMenuProps = {
    children: ReactNode
    target: BoardContextTarget | null
    onTargetClear: () => void
    onNewCoworker: (spaceId: string) => void
}

export function BoardContextMenu({ children, target, onTargetClear, onNewCoworker }: BoardContextMenuProps) {
    const t = useTranslations('builder.contextMenu')
    const agents = useBoardStore(state => state.agents)
    const spaces = useBoardStore(state => state.spaces)
    const deleteSpace = useBoardStore(state => state.deleteSpace)
    const coworkerMenu = useCoworkerMenu()
    const [deleteSpaceId, setDeleteSpaceId] = useState<string | null>(null)
    const [renameSpaceId, setRenameSpaceId] = useState<string | null>(null)
    const [accessSpaceId, setAccessSpaceId] = useState<string | null>(null)

    const targetAgent = target?.kind === 'agent' ? agents.find(agent => agent.id === target.id) : undefined
    const targetSpace = target?.kind === 'space' ? spaces.find(space => space.id === target.id) : undefined
    const spaceToDelete = deleteSpaceId ? spaces.find(space => space.id === deleteSpaceId) : undefined
    const agentsInSpaceToDelete = deleteSpaceId ? agents.filter(agent => agent.spaceId === deleteSpaceId).length : 0
    const spaceToRename = renameSpaceId ? spaces.find(space => space.id === renameSpaceId) : undefined
    const spaceForAccess = accessSpaceId ? spaces.find(space => space.id === accessSpaceId) : undefined
    const workspaceAdmin = useIsWorkspaceAdmin()
    const canManageSpace = useCanManageSpace(targetSpace?.id)
    const viewer = useBoxViewer()
    const { needsMachineReason } = useWorkspaceAccess()
    const features = useWorkspaceFeatures()
    const spaceReason = canManageSpace ? undefined : t('manageReason')

    return (
        <>
            <ContextMenu
                onOpenChange={open => {
                    if (!open) onTargetClear()
                }}
            >
                <ContextMenuTrigger asChild>
                    <div className="absolute inset-0">{children}</div>
                </ContextMenuTrigger>
                {targetAgent && (
                    <ContextMenuContent>
                        <ContextMenuLabel className="max-w-56 truncate ps-7">{targetAgent.name}</ContextMenuLabel>
                        <ContextMenuSeparator />
                        <CoworkerMenuItems agent={targetAgent} actions={coworkerMenu.actionsFor(targetAgent.id)} kit={CONTEXT_KIT} />
                    </ContextMenuContent>
                )}
                {targetSpace && (
                    <ContextMenuContent>
                        <ContextMenuLabel className="max-w-56 truncate ps-7">{targetSpace.name || t('untitledBox')}</ContextMenuLabel>
                        <ContextMenuSeparator />
                        {features.createCoworkers && (
                            <>
                                <Forbidden reason={spaceReason ?? needsMachineReason ?? undefined}>
                                    <ContextMenuItem disabled={!canManageSpace || !!needsMachineReason} className="w-full" onSelect={() => onNewCoworker(targetSpace.id)}>
                                        <CirclePlusIcon className="size-4" />
                                        {t('newCoworker')}
                                    </ContextMenuItem>
                                </Forbidden>
                                <ContextMenuSeparator />
                                <Forbidden reason={spaceReason}>
                                    <ContextMenuItem disabled={!canManageSpace} className="w-full" onSelect={() => setRenameSpaceId(targetSpace.id)}>
                                        <PencilIcon className="size-4" />
                                        {t('rename')}
                                    </ContextMenuItem>
                                </Forbidden>
                            </>
                        )}
                        <Forbidden reason={workspaceAdmin ? undefined : t('boxAccessAdminOnly')}>
                            <ContextMenuItem disabled={!workspaceAdmin} className="w-full" onSelect={() => setAccessSpaceId(targetSpace.id)}>
                                <UsersIcon className="size-4" />
                                {t('manageAccess')}
                            </ContextMenuItem>
                        </Forbidden>
                        {features.createCoworkers && (
                            <>
                                <ContextMenuSeparator />
                                <Forbidden reason={spaceReason}>
                                    <ContextMenuItem variant="destructive" disabled={!canManageSpace} className="w-full" onSelect={() => setDeleteSpaceId(targetSpace.id)}>
                                        <Trash2Icon className="size-4" />
                                        {t('delete')}
                                    </ContextMenuItem>
                                </Forbidden>
                            </>
                        )}
                    </ContextMenuContent>
                )}
            </ContextMenu>

            {coworkerMenu.dialogs}

            <RenameBoxDialog
                space={spaceToRename}
                open={!!renameSpaceId}
                onOpenChange={open => {
                    if (!open) setRenameSpaceId(null)
                }}
            />

            <BoxAccessDialog
                spaceId={accessSpaceId}
                boxName={spaceForAccess?.name}
                open={!!accessSpaceId}
                onOpenChange={open => {
                    if (!open) setAccessSpaceId(null)
                }}
            />

            <DeleteSpaceDialog
                open={!!deleteSpaceId}
                spaceId={deleteSpaceId ?? undefined}
                spaceName={spaceToDelete?.name ?? undefined}
                agentCount={agentsInSpaceToDelete}
                onOpenChange={open => {
                    if (!open) setDeleteSpaceId(null)
                }}
                onConfirm={() => {
                    if (deleteSpaceId) deleteSpace(deleteSpaceId, viewer)
                    setDeleteSpaceId(null)
                }}
            />
        </>
    )
}
