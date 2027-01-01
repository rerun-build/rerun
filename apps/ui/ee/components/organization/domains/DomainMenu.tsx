'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EllipsisIcon, Trash2Icon } from '@/lib/icons'

import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'

type DomainMenuProps = { hostname: string; removeLine: string; held: WriteGuard; onRemove: () => void }

export function DomainMenu({ hostname, removeLine, held, onRemove }: DomainMenuProps) {
    const t = useTranslations('organization.domains')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    const [confirming, setConfirming] = useState(false)
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button ref={trigger} variant="ghost" size="icon-sm" aria-label={t('more', { hostname })} className="shrink-0 text-muted-foreground">
                        <EllipsisIcon />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40" onCloseAutoFocus={onCloseAutoFocus}>
                    <DropdownMenuItem variant="destructive" onSelect={onSelect(() => setConfirming(true))}>
                        <Trash2Icon />
                        {t('remove')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={t('removeConfirm.title', { hostname })} description={removeLine} confirmLabel={t('removeConfirm.confirm')} onConfirm={onRemove} />
        </>
    )
}
