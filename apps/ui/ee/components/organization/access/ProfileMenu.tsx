'use client'

import type { AccessProfile } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CopyIcon, EllipsisIcon, PencilIcon, StarIcon, Trash2Icon, UsersIcon } from '@/lib/icons'

import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'

export type ProfileMenuActions = { onClients: (profile: AccessProfile) => void; onRename: (profile: AccessProfile) => void; onDuplicate: (profile: AccessProfile) => void; onMakeDefault: (profile: AccessProfile) => void; onDelete: (profile: AccessProfile) => void }

type ProfileMenuProps = ProfileMenuActions & { profile: AccessProfile; held: WriteGuard }

export function ProfileMenu({ profile, held, onClients, onRename, onDuplicate, onMakeDefault, onDelete }: ProfileMenuProps) {
    const t = useTranslations('organization.access')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button ref={trigger} variant="ghost" size="icon" aria-label={t('actions', { name: profile.name })} className="text-muted-foreground">
                    <EllipsisIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={onCloseAutoFocus}>
                <DropdownMenuItem onSelect={onSelect(() => onClients(profile))}>
                    <UsersIcon />
                    {t('chooseClients')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onSelect(() => onRename(profile))}>
                    <PencilIcon />
                    {t('rename')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onSelect(() => onDuplicate(profile))}>
                    <CopyIcon />
                    {t('duplicate')}
                </DropdownMenuItem>
                {!profile.isDefault && (
                    <>
                        <DropdownMenuItem onSelect={onSelect(() => onMakeDefault(profile))}>
                            <StarIcon />
                            {t('makeDefault')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={onSelect(() => onDelete(profile))}>
                            <Trash2Icon />
                            {t('delete')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
