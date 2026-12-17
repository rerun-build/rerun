'use client'

import { ORGANIZATION_API_BASE, ORGANIZATION_MCP_PATH } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { allocateOrganizationCreditAction, createOrganizationApiKeyAction, resendOrganizationWorkspaceInvitationAction } from '@/ee/actions/organization.actions'
import type { ConsoleSetup } from '@/ee/lib/organizations/console.server'
import { mcpServerName } from '@/lib/mcp/connect'

import { useCanAddPlace, useConsole, useWriteBlock } from './ConsoleProvider'
import { CreditTransferDialog } from './CreditTransferDialog'
import { FirstVisit } from './FirstVisit'
import { useBlockReason } from './useBlockReason'
import type { ConsoleWorkspace } from './types'
import { useConsoleChange } from './useConsoleChange'
import { WorkspacesView } from './WorkspacesView'

// The key the prompt of the welcome carries: enough to set the organization up, gone within the week.
const AGENT_SETUP_KEY = { name: 'Agent setup', access: 'write', expiresInDays: 7 } as const

// `origin` is where this page was served, for an organization with no address of its own.
export function WorkspacesScreen({ setup, origin }: { setup: ConsoleSetup | null; origin: string }) {
    const t = useTranslations('organization')
    const { workspaces, maxWorkspaces, reserveMicros, brand, billingNotice, reload } = useConsole()
    const block = useWriteBlock()
    const keyBlockReason = useBlockReason(useWriteBlock('owner'))
    const canAddPlace = useCanAddPlace()
    const { pending, run, submit } = useConsoleChange<string>(reload)
    const [giving, setGiving] = useState<ConsoleWorkspace | null>(null)
    const [dialogOpen, setDialogOpen] = useState(false)

    if (workspaces.length === 0 && setup) {
        const appUrl = brand.appUrl ?? origin
        const agent = {
            brandName: brand.name,
            mcpUrl: `${appUrl}${ORGANIZATION_MCP_PATH}`,
            restUrl: `${appUrl}${ORGANIZATION_API_BASE}`,
            serverName: mcpServerName(brand),
            onCreateKey: () => submit(() => createOrganizationApiKeyAction(AGENT_SETUP_KEY)),
            blockReason: keyBlockReason,
        }
        return <FirstVisit brand={brand} setup={setup} agent={agent} />
    }

    const resend = ({ id, pendingAdmin }: ConsoleWorkspace) => {
        if (!pendingAdmin) return
        void run(String(id), () => resendOrganizationWorkspaceInvitationAction(id, pendingAdmin.invitationId), { done: () => toast.success(t('people.resent', { email: pendingAdmin.email })) })
    }

    return (
        <>
            <WorkspacesView
                workspaces={workspaces}
                maxWorkspaces={maxWorkspaces}
                canAddPlace={canAddPlace}
                trialing={billingNotice?.status === 'trialing'}
                reserveMicros={reserveMicros}
                block={block}
                resendingId={pending ? Number(pending) : null}
                onAddCredit={workspace => {
                    setGiving(workspace)
                    setDialogOpen(true)
                }}
                onResend={resend}
            />
            {giving && <CreditTransferDialog direction={dialogOpen ? 'allocate' : null} onOpenChange={setDialogOpen} reserveMicros={reserveMicros} workspaces={workspaces} fixedWorkspaceId={giving.id} onSubmit={transfer => submit(() => allocateOrganizationCreditAction(transfer))} />}
        </>
    )
}
