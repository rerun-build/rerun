'use client'

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CopyIcon, EllipsisIcon, PencilIcon, Trash2Icon } from '@/lib/icons'

import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'

type RoleMenuProps = { name: string; held: WriteGuard; onRename: () => void; onDuplicate: () => void; onDelete: () => void }

export function RoleMenu({ name, held, onRename, onDuplicate, onDelete }: RoleMenuProps) {
    const t = useTranslations('organization.consoleRoles')
    const tRoles = useTranslations('dialogs.roles')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button ref={trigger} variant="outline" size="icon" aria-label={t('actions', { name })}>
                    <EllipsisIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={onCloseAutoFocus}>
                <DropdownMenuItem onSelect={onSelect(onRename)}>
                    <PencilIcon />
                    {tRoles('rename')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onSelect(onDuplicate)}>
                    <CopyIcon />
                    {tRoles('duplicate')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onSelect(onDelete)}>
                    <Trash2Icon />
                    {tRoles('delete')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
