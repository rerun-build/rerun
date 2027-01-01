'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DeleteWorkspaceDialog } from '@/components/dialogs/DeleteWorkspaceDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ArchiveIcon, CopyIcon, EllipsisIcon, Library, RotateCwIcon, SendIcon, Trash2Icon } from '@/lib/icons'

import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'
import { wholeCredits } from '../input'
import { isBusy, isOpenable, type ConsoleWorkspace } from '../types'
import type { ClientChange } from '../workspaces/useClientChanges'
import { taskOf } from './task'

type MenuAction = 'resend' | 'copyLink' | 'takeBack' | 'restart' | 'install' | 'archive' | 'delete'

type ClientMenuProps = {
    workspace: ConsoleWorkspace
    held: WriteGuard
    pending: ClientChange | null
    onResend: () => void
    onCopyLink: () => void
    onTakeBack: () => void
    onRestart: () => void
    // Absent without a template to give it.
    onInstall?: () => void
    onArchive: () => void
    onDelete: () => void
}

const BUSY_CHANGES: (ClientChange | null)[] = ['restart', 'archive', 'delete', 'copyLink', 'resend']

export function ClientMenu({ workspace, held, pending, onResend, onCopyLink, onTakeBack, onRestart, onInstall, onArchive, onDelete }: ClientMenuProps) {
    const t = useTranslations('organization')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    const [confirming, setConfirming] = useState<'restart' | 'archive' | 'delete' | null>(null)
    const close = (open: boolean) => !open && setConfirming(null)
    const { name, status, creditMicros, machine } = workspace
    const open = isOpenable(status)
    const busy = isBusy(status) ? t('danger.busy') : undefined
    const choose = (action: MenuAction, run: () => void) =>
        onSelect(() => {
            track('client_menu_action', { action })
            run()
        })
    return (
        <>
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                    <Button ref={trigger} variant="outline" size="icon" aria-label={t('client.more', { name })} loading={BUSY_CHANGES.includes(pending)}>
                        <EllipsisIcon />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-52" onCloseAutoFocus={onCloseAutoFocus}>
                    {open && workspace.pendingAdmin && workspace.memberCount === 0 && (
                        <>
                            <DropdownMenuItem onSelect={choose('resend', onResend)}>
                                <SendIcon />
                                {t('workspaces.menu.resend')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={choose('copyLink', onCopyLink)}>
                                <CopyIcon />
                                {t('workspaces.menu.copyLink')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                        </>
                    )}
                    {!busy && (
                        <Unavailable reason={wholeCredits(creditMicros) < 1 ? t('credit.workspaceEmpty') : undefined}>
                            {disabled => (
                                <DropdownMenuItem inset disabled={disabled} onSelect={choose('takeBack', onTakeBack)} className="w-full">
                                    {t('client.menu.takeBack')}
                                </DropdownMenuItem>
                            )}
                        </Unavailable>
                    )}
                    {open && (
                        <>
                            {taskOf(workspace) !== 'machine' && (
                                <Unavailable reason={machine === 'none' ? t('machine.notStarted') : undefined}>
                                    {disabled => (
                                        <DropdownMenuItem disabled={disabled} onSelect={choose('restart', () => setConfirming('restart'))} className="w-full">
                                            <RotateCwIcon />
                                            {t('client.menu.restart')}
                                        </DropdownMenuItem>
                                    )}
                                </Unavailable>
                            )}
                            {onInstall && (
                                <DropdownMenuItem onSelect={choose('install', onInstall)}>
                                    <Library />
                                    {t('client.menu.install')}
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={choose('archive', () => setConfirming('archive'))}>
                                <ArchiveIcon />
                                {t('danger.archive')}
                            </DropdownMenuItem>
                        </>
                    )}
                    <Unavailable reason={busy}>
                        {disabled => (
                            <DropdownMenuItem variant="destructive" disabled={disabled} onSelect={choose('delete', () => setConfirming('delete'))} className="w-full">
                                <Trash2Icon />
                                {t('client.menu.delete')}
                            </DropdownMenuItem>
                        )}
                    </Unavailable>
                </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog open={confirming === 'restart'} onOpenChange={close} title={t('machine.restartConfirm.title')} description={t('machine.restartConfirm.description')} confirmLabel={t('machine.restartConfirm.confirm')} confirmVariant="default" onConfirm={onRestart} />
            <ConfirmDialog open={confirming === 'archive'} onOpenChange={close} title={t('danger.archiveConfirm.title', { name })} description={t('danger.archiveConfirm.description')} confirmLabel={t('danger.archiveConfirm.confirm')} onConfirm={onArchive} />
            <DeleteWorkspaceDialog
                open={confirming === 'delete'}
                onOpenChange={close}
                name={name}
                title={t('danger.deleteConfirm.title')}
                description={t('danger.deleteConfirm.description')}
                confirmLabel={t('danger.deleteConfirm.confirm')}
                onConfirm={() => {
                    setConfirming(null)
                    onDelete()
                }}
            />
        </>
    )
}

function Unavailable({ reason, children }: { reason?: string; children: (disabled: boolean) => ReactNode }) {
    return (
        <TooltipDisabledReason reason={reason} side="left" className="flex w-full">
            {children(!!reason)}
        </TooltipDisabledReason>
    )
}
