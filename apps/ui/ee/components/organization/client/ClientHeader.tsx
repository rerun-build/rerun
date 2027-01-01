'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { RotateCwIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { isQuiet } from '../console-alerts'
import type { WriteGuard } from '../frame/WriteGuard'
import { SquareLogo } from '../SquareLogo'
import { isBusy, isOpenable, type ConsoleWorkspace } from '../types'
import { StatusBadge } from '../workspaces/StatusBadge'
import { useClientLine } from '../workspaces/useClientLine'

export function ClientIcon({ workspace }: { workspace: ConsoleWorkspace }) {
    return <SquareLogo name={workspace.name} iconUrl={workspace.iconUrl} className={cn('size-11 shrink-0 rounded-xl sm:size-13 sm:rounded-2xl', isQuiet(workspace) && 'opacity-50 grayscale')} />
}

// The status and the line of its card on Workspaces.
export function ClientLead({ workspace }: { workspace: ConsoleWorkspace }) {
    const t = useTranslations('organization.client')
    const lineOf = useClientLine()
    return (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <StatusBadge workspace={workspace} />
            <span className="min-w-0 text-sm break-words">{workspace.status === 'archived' ? t('archivedLine') : lineOf(workspace)}</span>
        </span>
    )
}

type ClientAsideProps = {
    workspace: ConsoleWorkspace
    host: string | null
    held: WriteGuard
    opening: boolean
    restoring: boolean
    menu: ReactNode
    onOpen: () => void
    onRestore: () => void
}

export function ClientAside({ workspace, host, held, opening, restoring, menu, onOpen, onRestore }: ClientAsideProps) {
    const t = useTranslations('organization')
    const { status } = workspace
    const open = () => {
        track('client_open_clicked', { status })
        onOpen()
    }
    return (
        <div className="flex w-full items-start gap-2 sm:w-auto">
            {menu}
            {isOpenable(status) ? (
                <span className="flex flex-col items-end gap-1 max-sm:flex-1">
                    <Button loading={opening} onClick={held.guard(open)} className="max-sm:w-full">
                        {t('workspaces.menu.open')}
                    </Button>
                    {host && <span className="text-xs text-muted-foreground max-sm:hidden">{t('client.opens', { host })}</span>}
                </span>
            ) : (
                <Button loading={restoring || status === 'restoring'} disabled={isBusy(status)} onClick={held.guard(onRestore)} className="max-sm:flex-1">
                    <RotateCwIcon />
                    {t('danger.restore')}
                </Button>
            )}
        </div>
    )
}
