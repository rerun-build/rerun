'use client'

import { track } from '@rerun/analytics/client'
import { creditsFromMicros } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { createWaitingClientAction } from '@/ee/actions/organization-start.actions'
import { allocateOrganizationCreditAction } from '@/ee/actions/organization.actions'
import { CONSOLE_SECTIONS, consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { CreditTransferDialog } from '../CreditTransferDialog'
import type { ConsoleWorkspace } from '../types'
import { useConsoleChange } from '../useConsoleChange'
import type { FirstClientState } from './FirstClient'
import { useAppHost } from './useAppHost'
import { useClientChanges } from './useClientChanges'
import { WorkspaceLimit } from './WorkspaceLimit'
import { WorkspacesView } from './WorkspacesView'

// `alreadyRuns`: the organization the sign-up found this person on already.
export function WorkspacesScreen({ first, alreadyRuns = null }: { first: FirstClientState; alreadyRuns?: string | null }) {
    const t = useTranslations('organization.workspaces')
    const tClient = useTranslations('organization.newClient')
    const router = useRouter()
    const { workspaces, maxWorkspaces, reserveMicros, billingNotice, reload } = useConsole()
    const block = useWriteBlock()
    const host = useAppHost()
    const changes = useClientChanges(reload, 'list')
    const { submit } = useConsoleChange(reload)
    const waiting = useConsoleChange<'create'>(reload)
    const [givingTo, setGivingTo] = useState<number | null>(null)
    const [dialogOpen, setDialogOpen] = useState(false)

    useEffect(() => {
        if (alreadyRuns === null) return
        toast.info(tClient('alreadyRuns', { organization: alreadyRuns }), { id: 'already-runs' })
        window.history.replaceState(null, '', CONSOLE_SECTIONS.workspaces)
    }, [alreadyRuns, tClient])

    // Its page sells credits when the reserve has none to give.
    const addCredits = ({ id }: ConsoleWorkspace) => {
        if (creditsFromMicros(reserveMicros) < 1) return router.push(`${consoleWorkspacePath(id)}#credits`)
        setGivingTo(id)
        setDialogOpen(true)
    }

    const createWaiting = () => {
        let created: number | null = null
        const create = async () => {
            const result = await createWaitingClientAction()
            if (result.ok) created = result.client?.workspaceId ?? null
            return result
        }
        void waiting.run('create', create, {
            done: () => {
                toast.success(t('waiting.retry.done', { name: first.waiting?.name ?? '' }))
                if (created !== null) router.push(consoleWorkspacePath(created))
            },
        })
    }

    return (
        <>
            <WorkspacesView
                workspaces={workspaces}
                maxWorkspaces={maxWorkspaces}
                block={block}
                trialEndsAt={billingNotice?.status === 'trialing' ? billingNotice.date : null}
                host={host}
                first={first}
                creatingWaiting={waiting.pending !== null}
                pending={changes.pending}
                actions={{ onOpen: changes.open, onResend: changes.resend, onCopyLink: changes.copyLink, onAddCredits: addCredits, onArchive: changes.archive, onRestore: changes.restore }}
                onCreateWaiting={createWaiting}
                limit={shown => <WorkspaceLimit shown={shown} />}
            />
            {givingTo !== null && (
                <CreditTransferDialog
                    direction={dialogOpen ? 'allocate' : null}
                    onOpenChange={setDialogOpen}
                    reserveMicros={reserveMicros}
                    workspaces={workspaces}
                    fixedWorkspaceId={givingTo}
                    onSubmit={async transfer => {
                        const result = await submit(() => allocateOrganizationCreditAction(transfer))
                        if (result.ok) track('console_credits_given', { clients: 1, credits: transfer.credits, refused: 0 })
                        return result
                    }}
                />
            )}
        </>
    )
}
