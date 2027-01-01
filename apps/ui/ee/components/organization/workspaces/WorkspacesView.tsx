'use client'

import { track } from '@rerun/analytics/client'
import { longDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState, type MouseEvent, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { CONSOLE_NEW_WORKSPACE, consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import { PlusIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import { holdsPlace, type ConsoleWorkspace, type WriteBlock } from '../types'
import type { CardActions, ClientActions } from './CardActions'
import { ClientCard } from './ClientCard'
import { ClientCards } from './ClientCards'
import { FirstClient, type FirstClientState } from './FirstClient'
import { GoLiveTask } from './GoLiveTask'
import { Places } from './Places'
import { inFilter, isSettingUp } from './standing'
import type { PendingChange } from './useClientChanges'

type WorkspacesViewProps = {
    workspaces: ConsoleWorkspace[]
    maxWorkspaces: number
    block: WriteBlock | null
    trialEndsAt?: string | null
    host?: string | null
    first?: FirstClientState
    creatingWaiting?: boolean
    pending: PendingChange | null
    actions: ClientActions
    onCreateWaiting?: () => void
    // What opens one more workspace once they are all in use.
    limit?: (shown: boolean) => ReactNode
}

const NO_FIRST: FirstClientState = { planNotStarted: false, waiting: null }

export function WorkspacesView({ workspaces, maxWorkspaces, block, trialEndsAt = null, host = null, first = NO_FIRST, creatingWaiting = false, pending, actions, onCreateWaiting = () => {}, limit }: WorkspacesViewProps) {
    const t = useTranslations('organization')
    const locale = useLocale()
    const held = useHeldBy(block)
    const [limitShown, setLimitShown] = useState(false)
    const [archiving, setArchiving] = useState<ConsoleWorkspace | null>(null)
    const taken = workspaces.filter(({ status }) => holdsPlace(status)).length
    const full = taken >= maxWorkspaces
    const trial = trialEndsAt !== null
    const kept = workspaces.filter(workspace => inFilter(workspace, 'all'))

    if (workspaces.length === 0)
        return (
            <ConsolePage title={t('workspaces.title')} lead={t('workspaces.lead.empty')}>
                <FirstClient {...first} held={held} creating={creatingWaiting} onCreateWaiting={onCreateWaiting} />
            </ConsolePage>
        )

    const showLimit = () => {
        track('console_workspaces_limit_shown', { plan: trial ? 'trial' : 'paid' })
        setLimitShown(true)
    }
    const startNew = (event: MouseEvent<HTMLAnchorElement>) => {
        if (held.block) return held.guard(() => {})(event)
        track('console_workspaces_new_clicked', { full })
        if (!full) return
        event.preventDefault()
        showLimit()
    }
    const onCard: CardActions = { ...actions, onArchive: setArchiving, onRestore: workspace => actions.onRestore(workspace, showLimit) }

    // On the trial the test client is the page's task until it is live.
    const testClient = trial && kept.length === 1 && isSettingUp(kept[0]) ? kept[0] : null
    const listed = testClient ? workspaces.filter(({ id }) => id !== testClient.id) : workspaces
    const pendingOn = (id: number) => (pending?.id === id ? pending.change : null)

    return (
        <ConsolePage
            title={t('workspaces.title')}
            lead={trial && kept.length <= 1 ? t('workspaces.lead.trial', { date: longDate(trialEndsAt, locale) }) : t('workspaces.lead.paying', { count: kept.length, live: workspaces.filter(workspace => inFilter(workspace, 'live')).length })}
            aside={
                <Places taken={taken} max={maxWorkspaces} trial={trial}>
                    <Button asChild className="shrink-0 max-sm:w-full">
                        <Link href={CONSOLE_NEW_WORKSPACE} data-console-target="new" onClick={startNew}>
                            <PlusIcon />
                            {t('workspaces.new')}
                        </Link>
                    </Button>
                </Places>
            }
        >
            {limit && <div className="empty:hidden">{limit(limitShown && full)}</div>}
            {testClient && (
                <GoLiveTask
                    workspace={testClient}
                    line={t('workspaces.golive.trial', { date: longDate(trialEndsAt!, locale) })}
                    host={host}
                    held={held}
                    pending={pendingOn(testClient.id)}
                    onResend={() => actions.onResend(testClient)}
                    onCopyLink={() => actions.onCopyLink(testClient)}
                    action={
                        <Button asChild>
                            <Link href={consoleWorkspacePath(testClient.id)} data-console-target="workspace">
                                {t('workspaces.golive.open', { name: testClient.name })}
                            </Link>
                        </Button>
                    }
                />
            )}
            {listed.length > 0 && <ClientCards workspaces={listed} card={workspace => <ClientCard workspace={workspace} held={held} actions={onCard} pending={pendingOn(workspace.id)} />} />}
            <ConfirmDialog
                open={archiving !== null}
                onOpenChange={open => !open && setArchiving(null)}
                title={t('danger.archiveConfirm.title', { name: archiving?.name ?? '' })}
                description={t('danger.archiveConfirm.description')}
                confirmLabel={t('danger.archiveConfirm.confirm')}
                onConfirm={() => {
                    if (archiving) actions.onArchive(archiving)
                    setArchiving(null)
                }}
            />
        </ConsolePage>
    )
}
