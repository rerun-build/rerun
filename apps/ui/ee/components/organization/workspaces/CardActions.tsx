'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import { ArchiveIcon, CoinsIcon, CopyIcon, EllipsisIcon, ExternalLinkIcon, SendIcon, ServerIcon } from '@/lib/icons'

import { alertOf } from '../console-alerts'
import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'
import { isOpenable, type ConsoleWorkspace } from '../types'
import type { ClientChange } from './useClientChanges'

export type CardActions = Record<'onOpen' | 'onResend' | 'onCopyLink' | 'onAddCredits' | 'onArchive' | 'onRestore', (workspace: ConsoleWorkspace) => void>
// `onFull` once the plan has no place for the client to restore.
export type ClientActions = Omit<CardActions, 'onRestore'> & { onRestore: (workspace: ConsoleWorkspace, onFull: () => void) => void }

type CardActionProps = { workspace: ConsoleWorkspace; held: WriteGuard; actions: CardActions; pending: ClientChange | null }

const machinePath = (workspaceId: number) => `${consoleWorkspacePath(workspaceId)}#machine`

type CardChoice = 'open' | 'resend' | 'copyLink' | 'addCredits' | 'machine' | 'archive' | 'restore'
const tracked = (action: CardChoice, run: () => void) => () => {
    track('console_workspaces_card_action', { action })
    run()
}

// The one thing to do about a client. The narrowest cards leave it to their menu.
export function CardAction({ workspace, held, actions, pending }: CardActionProps) {
    const t = useTranslations('organization.workspaces.menu')
    const alert = alertOf(workspace)
    if (!alert) return null
    const look = { variant: 'outline', size: 'sm', className: 'hidden @2xs:inline-flex' } as const
    if (alert.kind === 'machine' || alert.kind === 'disk')
        return (
            <Button asChild {...look}>
                <Link href={machinePath(workspace.id)} onClick={tracked('machine', () => {})}>
                    {t('machine')}
                </Link>
            </Button>
        )
    if (alert.kind === 'invite')
        return (
            <Button {...look} loading={pending === 'resend'} onClick={held.guard(tracked('resend', () => actions.onResend(workspace)))}>
                {t('resend')}
            </Button>
        )
    return (
        <Button {...look} onClick={held.guard(tracked('addCredits', () => actions.onAddCredits(workspace)))}>
            {t('addCredits')}
        </Button>
    )
}

export function CardMenu({ workspace, held, actions, pending }: CardActionProps) {
    const t = useTranslations('organization.workspaces')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    const { id, name, status, pendingAdmin } = workspace
    const alert = alertOf(workspace)
    const open = isOpenable(status)
    const choose = (action: CardChoice, run: (workspace: ConsoleWorkspace) => void) => onSelect(tracked(action, () => run(workspace)))
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <Button ref={trigger} variant="outline" size="icon-sm" aria-label={t('moreFor', { name })} loading={pending !== null && !(pending === 'resend' && alert?.kind === 'invite')}>
                    <EllipsisIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-48" onCloseAutoFocus={onCloseAutoFocus}>
                <DropdownMenuItem asChild inset={open || undefined}>
                    <Link href={consoleWorkspacePath(id)}>{t('menu.details')}</Link>
                </DropdownMenuItem>
                {status === 'archived' && <DropdownMenuItem onSelect={choose('restore', actions.onRestore)}>{t('menu.restore')}</DropdownMenuItem>}
                {open && (
                    <>
                        <DropdownMenuItem onSelect={choose('open', actions.onOpen)}>
                            <ExternalLinkIcon />
                            {t('menu.open')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {pendingAdmin && (
                            <>
                                <DropdownMenuItem onSelect={choose('resend', actions.onResend)}>
                                    <SendIcon />
                                    {t('menu.resend')}
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={choose('copyLink', actions.onCopyLink)}>
                                    <CopyIcon />
                                    {t('menu.copyLink')}
                                </DropdownMenuItem>
                            </>
                        )}
                        <DropdownMenuItem onSelect={choose('addCredits', actions.onAddCredits)}>
                            <CoinsIcon />
                            {t('menu.addCredits')}
                        </DropdownMenuItem>
                        {(alert?.kind === 'machine' || alert?.kind === 'disk') && (
                            <DropdownMenuItem asChild>
                                <Link href={machinePath(id)}>
                                    <ServerIcon />
                                    {t('menu.machine')}
                                </Link>
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={choose('archive', actions.onArchive)}>
                            <ArchiveIcon />
                            {t('menu.archive')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
