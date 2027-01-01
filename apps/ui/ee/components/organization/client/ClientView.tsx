'use client'

import { track } from '@rerun/analytics/client'
import type { TemplateKeepOff } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import type { Role } from '@/components/settings/roles/permission-catalog'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'

import type { BuyCredit } from '../BuyCreditDialog'
import { CreditTransferDialog } from '../CreditTransferDialog'
import { useHeldBy } from '../frame/WriteGuard'
import { InviteDialog } from '../InviteDialog'
import { ConsolePage } from '../page/ConsolePage'
import { InstallTemplatesDialog, type PickableTemplate } from '../TemplatePicker'
import { holdsPlace, isBusy, isOpenable, type ConsoleInvitation, type ConsoleMachine, type ConsolePerson, type ConsoleResult, type ConsoleWorkspace, type CreditTransfer, type InviteAnswer, type WriteBlock } from '../types'
import type { ClientChange } from '../workspaces/useClientChanges'
import { BoardCard } from './BoardCard'
import { ClientCredits } from './ClientCredits'
import { ClientAside, ClientIcon, ClientLead } from './ClientHeader'
import { ClientMenu } from './ClientMenu'
import { ClientPeople } from './ClientPeople'
import { ClientTask } from './ClientTask'
import { GiveCredits } from './GiveCredits'
import { taskOf } from './task'
import { useClientRoles } from './useClientRoles'

export type ClientPageActions = Record<'onOpen' | 'onResend' | 'onCopyLink' | 'onRestart' | 'onArchive' | 'onDelete', () => void> & {
    // `onFull` once the plan has no place for it.
    onRestore: (onFull: () => void) => void
    onInvite: (email: string, roleId: string) => Promise<ConsoleResult<InviteAnswer>>
    onRoleChange: (person: ConsolePerson<string>, roleId: string) => void
    onRemove: (person: ConsolePerson<string>) => void
    onRevoke: (invitation: ConsoleInvitation) => void
    onAllocate: (transfer: CreditTransfer) => Promise<ConsoleResult>
    onTakeBack: (transfer: CreditTransfer) => Promise<ConsoleResult>
    // Absent where nothing is sold.
    onBuy?: BuyCredit
    onInstallTemplates?: (templateIds: string[], keepOff: TemplateKeepOff) => void
    // Absent where nobody answers.
    onSupport?: () => void
}

type ClientViewProps = {
    workspace: ConsoleWorkspace
    // Each by the id of their role in `roles`.
    members: ConsolePerson<string>[]
    invitations: ConsoleInvitation[]
    roles?: Role[]
    reserveMicros: number
    machine: ConsoleMachine
    usage: ReactNode
    trialEndsAt?: string | null
    host?: string | null
    block: WriteBlock | null
    // What is running right now, so its button waits and the others stay put.
    pending: ClientChange | null
    actions: ClientPageActions
    // The agency's templates this workspace may receive.
    templates?: PickableTemplate[]
    // Every workspace of the plan is in use, and what says how to open another.
    full?: boolean
    limit?: (shown: boolean) => ReactNode
    // What it runs on and what its people may do, absent where the view is drawn without a server behind it.
    children?: ReactNode
}

export function ClientView({ workspace, members, invitations, roles, reserveMicros, machine, usage, trialEndsAt = null, host = null, block, pending, actions, templates = [], full = false, limit, children }: ClientViewProps) {
    const t = useTranslations('organization')
    const held = useHeldBy(block)
    const [inviting, setInviting] = useState(false)
    const [takingBack, setTakingBack] = useState(false)
    const [installing, setInstalling] = useState(false)
    const [refusedRestore, setRefusedRestore] = useState(false)
    const { options, isAdmin } = useClientRoles(roles)
    const { name, status } = workspace
    const unavailable = isOpenable(status) ? undefined : isBusy(status) ? t('client.notReady') : t('client.restoreFirst')
    const noPlace = full && !holdsPlace(status)

    const restore = () =>
        actions.onRestore(() => {
            setRefusedRestore(true)
            track('client_restore_blocked', { reason: 'plan_full' })
        })
    const invite = () => setInviting(true)
    const install = actions.onInstallTemplates && templates.length > 0 ? () => setInstalling(true) : undefined
    const credits = <GiveCredits workspace={workspace} reserveMicros={reserveMicros} held={held} unavailable={unavailable} onAllocate={actions.onAllocate} onBuy={actions.onBuy} />

    return (
        <ConsolePage
            title={name}
            icon={<ClientIcon workspace={workspace} />}
            lead={<ClientLead workspace={workspace} />}
            back={{ label: t('workspaces.title'), href: CONSOLE_SECTIONS.workspaces!, always: true }}
            aside={
                <ClientAside
                    workspace={workspace}
                    host={host}
                    held={held}
                    opening={pending === 'open'}
                    restoring={pending === 'restore'}
                    onOpen={actions.onOpen}
                    onRestore={restore}
                    menu={<ClientMenu workspace={workspace} held={held} pending={pending} onResend={actions.onResend} onCopyLink={actions.onCopyLink} onTakeBack={() => setTakingBack(true)} onRestart={actions.onRestart} onInstall={install} onArchive={actions.onArchive} onDelete={actions.onDelete} />}
                />
            }
        >
            <div className="flex flex-col gap-12">
                <ClientTask
                    workspace={workspace}
                    trialEndsAt={trialEndsAt}
                    host={host}
                    held={held}
                    pending={pending}
                    credits={credits}
                    limit={limit?.(refusedRestore && noPlace)}
                    onResend={actions.onResend}
                    onCopyLink={actions.onCopyLink}
                    onInvite={invite}
                    onInstall={install}
                    onRestart={actions.onRestart}
                    onRestore={restore}
                    onSupport={actions.onSupport}
                />
                {taskOf(workspace) === null && <BoardCard workspace={workspace} machine={machine} />}
                <ClientCredits workspace={workspace} reserveMicros={reserveMicros} trial={trialEndsAt !== null} credits={credits} usage={usage} />
                <ClientPeople members={members} invitations={invitations} roles={options} isAdmin={isAdmin} held={held} unavailable={unavailable} onInvite={invite} onRoleChange={actions.onRoleChange} onRemove={actions.onRemove} onRevoke={actions.onRevoke} />
                {children}
            </div>

            <InviteDialog open={inviting} onOpenChange={setInviting} title={t('invite.workspaceTitle', { name })} roles={options} onInvite={actions.onInvite} />
            {actions.onInstallTemplates && <InstallTemplatesDialog open={installing} onOpenChange={setInstalling} workspaceName={name} templates={templates} onInstall={actions.onInstallTemplates} />}
            <CreditTransferDialog direction={takingBack ? 'takeBack' : null} onOpenChange={setTakingBack} reserveMicros={reserveMicros} workspaces={[workspace]} fixedWorkspaceId={workspace.id} onSubmit={actions.onTakeBack} />
        </ConsolePage>
    )
}
