'use client'

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { BoxIcon, CirclePlusIcon, GridIcon, PlusIcon } from '@/lib/icons'
import { useBuilderDialogsStore } from '@/stores/builder-dialogs.store'

/**
 * The one "+" beside the Coworkers heading: what the list can grow by. An item that cannot be used says why
 * under its name, where a tooltip would show neither on a touch screen nor on the menu's keyboard focus.
 */
export function SidebarCreateMenu({ newBoxReason }: { newBoxReason: string | null }) {
    const t = useTranslations('workspaceView.list')
    const tBuilder = useTranslations('builder.toolbar')
    const { needsMachineReason } = useWorkspaceAccess()
    const openNewAgent = useBuilderDialogsStore(s => s.openNewAgent)
    const setNewBoxOpen = useBuilderDialogsStore(s => s.setNewBoxOpen)
    const openLibrary = useBuilderDialogsStore(s => s.openLibrary)
    const items = [
        { key: 'coworker', icon: CirclePlusIcon, label: tBuilder('newCoworker'), reason: needsMachineReason, onSelect: openNewAgent },
        { key: 'template', icon: GridIcon, label: t('fromTemplate'), reason: needsMachineReason, onSelect: () => openLibrary() },
        { key: 'box', icon: BoxIcon, label: t('newBox'), reason: newBoxReason, onSelect: () => setNewBoxOpen(true) },
    ]

    return (
        <DropdownMenu>
            <TooltipLabeled label={tBuilder('create')}>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={tBuilder('create')} className="data-[state=open]:bg-accent">
                        <PlusIcon className="size-4" />
                    </Button>
                </DropdownMenuTrigger>
            </TooltipLabeled>
            <DropdownMenuContent align="end" className="w-auto max-w-64">
                {items.map(({ key, icon: Icon, label, reason, onSelect }) => (
                    <DropdownMenuItem key={key} disabled={!!reason} onSelect={onSelect} className="items-start gap-2">
                        <Icon className="mt-0.5 size-4" />
                        <span className="flex min-w-0 flex-col">
                            <span className="whitespace-nowrap">{label}</span>
                            {reason && <span className="text-xs text-muted-foreground">{reason}</span>}
                        </span>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
