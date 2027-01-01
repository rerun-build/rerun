'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CameraIcon, DownloadIcon, EllipsisIcon, InfoIcon, Trash2Icon, UsersIcon } from '@/lib/icons'

import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'
import type { ConsoleTemplate } from '../types'

export type TemplateActions = {
    onDetails: (template: ConsoleTemplate) => void
    onInstall: (template: ConsoleTemplate) => void
    onReach: (template: ConsoleTemplate) => void
    onRecapture: (template: ConsoleTemplate) => void
    onDelete: (template: ConsoleTemplate) => void
}

export function TemplateMenu({ template, held, onDetails, onInstall, onReach, onRecapture, onDelete }: { template: ConsoleTemplate; held: WriteGuard } & TemplateActions) {
    const t = useTranslations('organization.templates')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    const [confirming, setConfirming] = useState(false)
    return (
        <>
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                    <Button ref={trigger} variant="outline" size="icon-sm" aria-label={t('menu', { name: template.name })} className="shrink-0 text-muted-foreground">
                        <EllipsisIcon />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-56" onCloseAutoFocus={onCloseAutoFocus}>
                    <DropdownMenuItem onSelect={() => onDetails(template)}>
                        <InfoIcon />
                        {t('details')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={onSelect(() => onInstall(template))}>
                        <DownloadIcon />
                        {t('installIn.action')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={onSelect(() => onReach(template))}>
                        <UsersIcon />
                        {t('reachItem')}
                    </DropdownMenuItem>
                    {template.source && (
                        <DropdownMenuItem onSelect={onSelect(() => onRecapture(template))}>
                            <CameraIcon />
                            {t('recapture')}
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={onSelect(() => setConfirming(true))}>
                        <Trash2Icon />
                        {t('delete')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={t('deleteConfirm.title', { name: template.name })}
                description={t('deleteConfirm.description')}
                confirmLabel={t('deleteConfirm.confirm')}
                confirmVariant="destructive"
                onConfirm={() => onDelete(template)}
            />
        </>
    )
}
