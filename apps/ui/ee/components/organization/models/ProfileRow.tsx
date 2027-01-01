'use client'

import type { AiProfile, OpenRouterModel, OrganizationModelKey } from '@rerun/contracts'
import { PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EllipsisIcon, PencilIcon, StarIcon, Trash2Icon } from '@/lib/icons'

import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'
import { LimitNote } from '../page/LimitNote'
import { DefaultBadge } from './AiProfileList'
import { LevelChips, PayersLine, PayerTile } from './ProfileParts'

type ProfileRowActions = {
    onEdit: (profile: AiProfile) => void
    onMakeDefault: (profile: AiProfile) => void
    onDelete: (profile: AiProfile) => void
    onDeleteBlocked: () => void
}

type ProfileRowProps = ProfileRowActions & { profile: AiProfile; keys: OrganizationModelKey[]; openRouterModels: OpenRouterModel[]; held: WriteGuard }

export function ProfileRow({ profile, keys, openRouterModels, held, onEdit, onMakeDefault, onDelete, onDeleteBlocked }: ProfileRowProps) {
    const t = useTranslations('organization.models.profiles')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    const [deleting, setDeleting] = useState(false)
    const [blocked, setBlocked] = useState(false)
    const { name, levels, isDefault, workspaceIds } = profile
    const inUse = workspaceIds.length > 0

    const askDelete = () => {
        if (!inUse) return setDeleting(true)
        setBlocked(true)
        onDeleteBlocked()
    }

    return (
        <>
            <PanelRow
                leading={<PayerTile levels={levels} />}
                title={
                    <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{name}</span>
                        {isDefault && <DefaultBadge />}
                    </span>
                }
                description={t('usedBy', { count: workspaceIds.length })}
                onClick={held.allow(() => onEdit(profile))}
                actions={
                    // A press on the menu, drawn elsewhere on the page, still bubbles to the row.
                    <span className="flex items-center gap-0.5" onClick={event => event.stopPropagation()}>
                        <Button variant="ghost" size="icon-sm" aria-label={t('edit', { name })} className="text-muted-foreground" onClick={held.guard(() => onEdit(profile))}>
                            <PencilIcon />
                        </Button>
                        {isDefault ? (
                            <span aria-hidden className="size-7 shrink-0" />
                        ) : (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button ref={trigger} variant="ghost" size="icon-sm" aria-label={t('more', { name })} className="text-muted-foreground">
                                        <EllipsisIcon />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" onCloseAutoFocus={onCloseAutoFocus}>
                                    <DropdownMenuItem onSelect={onSelect(() => onMakeDefault(profile))}>
                                        <StarIcon />
                                        {t('makeDefault')}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem variant="destructive" onSelect={onSelect(askDelete)}>
                                        <Trash2Icon />
                                        {t('delete')}
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </span>
                }
            >
                <span className="mt-1 flex min-w-0 flex-col">
                    <PayersLine levels={levels} keys={keys} />
                    <LevelChips levels={levels} keys={keys} openRouterModels={openRouterModels} />
                </span>
            </PanelRow>
            <div className="px-3">
                <LimitNote shown={blocked && inUse} title={t('inUse.title', { count: workspaceIds.length })} line={t('inUse.line')} className="mb-3" />
            </div>
            <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={t('deleteConfirm.title', { name })} description={t('deleteConfirm.line')} confirmLabel={t('delete')} onConfirm={() => onDelete(profile)} />
        </>
    )
}
