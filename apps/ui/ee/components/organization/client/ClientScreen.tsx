'use client'

import { track } from '@rerun/analytics/client'
import { SUPPORT_CHAT_ENABLED } from '@rerun/cloud/support'
import { formatList } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { Suspense, use, useEffect } from 'react'
import { toast } from 'sonner'

import { allocateOrganizationCreditAction, inviteOrganizationWorkspaceMemberAction, listOrganizationWorkspaceMembersAction, loadOrganizationWorkspaceAction, removeOrganizationWorkspaceMemberAction, revokeOrganizationWorkspaceInvitationAction, setOrganizationWorkspaceMemberRoleAction, takeBackOrganizationCreditAction } from '@/ee/actions/organization.actions'
import { resizeOrganizationWorkspaceAction } from '@/ee/actions/organization-billing.actions'
import { installOrganizationTemplatesAction } from '@/ee/actions/organization-templates.actions'
import { creditBalance, type CreditUsage } from '@/ee/lib/billing/credit-usage'
import type { OrganizationWorkspaceDetail } from '@/ee/services/organization-workspaces.service'
import { useErrorText } from '@/hooks/useErrorText'
import { openCrisp } from '@/lib/crisp'
import { randomUuid } from '@/lib/random-uuid'

import { consoleMachineOf, consoleMachinePerformanceOf, consoleMembersOf, consoleWorkspaceOf, type WorkspacePeople } from '../console-data'
import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { useWriteGuard } from '../frame/WriteGuard'
import type { PickableTemplate } from '../TemplatePicker'
import { consoleStatusOf, isBusy, isOpenable, type CreditTransfer } from '../types'
import { useBuyCredit } from '../useBuyCredit'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { useTakeBackNotice } from '../useTakeBackNotice'
import { useTrialEndConfirm } from '../useTrialEndConfirm'
import { useAppHost } from '../workspaces/useAppHost'
import { useClientChanges } from '../workspaces/useClientChanges'
import { WorkspaceLimit } from '../workspaces/WorkspaceLimit'
import { ClientAccess } from './ClientAccess'
import { ClientMachine } from './ClientMachine'
import { ClientModels } from './ClientModels'
import { ClientPrivacy } from './ClientPrivacy'
import { ClientProApps } from './ClientProApps'
import { ClientReplays } from './ClientReplays'
import { ClientUsage } from './ClientUsage'
import { ClientView } from './ClientView'
import type { MachineResize } from './MachineSize'
import { taskOf } from './task'
import { useClientPageEvents } from './useClientPageEvents'

type Loaded = { workspace: OrganizationWorkspaceDetail }

type ClientScreenProps = { initial: Loaded; initialPeople: WorkspacePeople; usage: Promise<CreditUsage | null>; templates: PickableTemplate[] }

// A machine being resized is read again until it runs at its new size.
const isWaiting = ({ workspace }: Loaded) => isBusy(consoleStatusOf(workspace)) || workspace.sizing.resizing

export function ClientScreen({ initial, initialPeople, usage, templates }: ClientScreenProps) {
    const workspaceId = initial.workspace.id
    const t = useTranslations('organization')
    const locale = useLocale()
    const errorText = useErrorText()
    const { userId, viewer, reserveMicros, billingNotice, maxWorkspaces, placesTaken, reload: reloadConsole } = useConsole()
    const buy = useBuyCredit(workspaceId)
    const block = useWriteBlock()
    const host = useAppHost()
    // A larger machine is billed to the organization: owners only, like its Pro apps.
    const machineHeld = useWriteGuard('owner')
    const { data, reload: reloadWorkspace } = useConsoleData(initial, () => loadOrganizationWorkspaceAction(workspaceId), { waiting: isWaiting })
    const people = useConsoleData(initialPeople, () => listOrganizationWorkspaceMembersAction(workspaceId))
    const reload = () => Promise.all([reloadWorkspace(), reloadConsole()])
    const changes = useClientChanges(reload, 'client')
    const templating = useConsoleChange(reload)
    const credit = useConsoleChange(reload)
    const resizing = useConsoleChange(reload)
    const access = useConsoleChange(() => Promise.all([people.reload(), reload()]))
    const resizeTrial = useTrialEndConfirm()
    const noticeTakeBack = useTakeBackNotice()

    const { workspace } = data
    const { sizing } = workspace
    const shown = consoleWorkspaceOf(workspace, t('workspaces.unnamed'))
    const task = taskOf(shown)
    const trialEndsAt = billingNotice?.status === 'trialing' ? billingNotice.date : null
    const unavailable = isOpenable(shown.status) ? undefined : isBusy(shown.status) ? t('client.notReady') : t('client.restoreFirst')

    useClientPageEvents({ status: shown.status, trial: trialEndsAt !== null, task })
    // Opened from the list on the part of the page its card spoke of.
    useEffect(() => {
        const { hash } = window.location
        if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
    }, [])

    const expectMembers = (change: (members: WorkspacePeople['members']) => WorkspacePeople['members']) => people.expect(current => ({ ...current, members: change(current.members) }))

    const allocate = async (transfer: CreditTransfer) => {
        const result = await credit.submit(() => allocateOrganizationCreditAction(transfer))
        if (result.ok) {
            track('client_credit_added', { credits: transfer.credits, from: task === 'credit' ? 'task' : 'summary' })
            toast.success(t('client.credits.added', { count: transfer.credits, name: shown.name }))
        }
        return result
    }

    const takeBack = async (transfer: CreditTransfer) => {
        const result = await credit.submit(() => takeBackOrganizationCreditAction(transfer))
        if (result.ok) noticeTakeBack(transfer, result.micros)
        return result
    }

    const resize: MachineResize = {
        current: sizing.size,
        machine: sizing.reading,
        storagePacks: sizing.storagePacks,
        giftedStorageGib: sizing.giftedStorageGib,
        resizing: sizing.resizing,
        onResize: async size => {
            const requestId = randomUuid()
            const result = await resizing.change(() => resizeTrial.confirmTrialEnd(endTrial => resizeOrganizationWorkspaceAction(workspaceId, size, requestId, endTrial)))
            if (result.ok) {
                track('client_settings_changed', { setting: 'machine_size', custom: true })
                toast.success(t('machine.size.resizing'))
            }
            return result
        },
    }

    return (
        <>
            {resizeTrial.dialog}
            <ClientView
                workspace={shown}
                {...consoleMembersOf(people.data, userId)}
                reserveMicros={reserveMicros}
                machine={consoleMachineOf(workspace)}
                usage={
                    <Suspense fallback={<ClientUsage balance={null} usage={null} />}>
                        <SpentCredit usage={usage} usedMicros={workspace.usedMicros} leftMicros={workspace.leftMicros} />
                    </Suspense>
                }
                trialEndsAt={trialEndsAt}
                host={host}
                block={block}
                pending={changes.pending?.change ?? null}
                templates={templates}
                full={placesTaken >= maxWorkspaces}
                limit={isShown => <WorkspaceLimit shown={isShown} />}
                actions={{
                    onOpen: () => changes.open(shown),
                    onResend: () => changes.resend(shown),
                    onCopyLink: () => changes.copyLink(shown),
                    onRestart: () => changes.restart(shown),
                    onArchive: () => changes.archive(shown),
                    onRestore: onFull => changes.restore(shown, onFull),
                    onDelete: () => changes.remove(shown),
                    onInvite: (email, role) => access.submit(() => inviteOrganizationWorkspaceMemberAction(workspaceId, email, role)),
                    onRoleChange: (person, role) => {
                        const undo = expectMembers(members => members.map(member => (member.userId === person.userId ? { ...member, roleId: role } : member)))
                        void access.change(() => setOrganizationWorkspaceMemberRoleAction(workspaceId, person.userId, role), undo)
                    },
                    onRemove: person => {
                        const undo = expectMembers(members => members.filter(member => member.userId !== person.userId))
                        void access.change(() => removeOrganizationWorkspaceMemberAction(workspaceId, person.userId), undo)
                    },
                    onRevoke: invitation => {
                        const undo = people.expect(current => ({ ...current, invites: current.invites.filter(invite => invite.id !== invitation.id) }))
                        void access.change(() => revokeOrganizationWorkspaceInvitationAction(workspaceId, invitation.id), undo)
                    },
                    onAllocate: allocate,
                    onTakeBack: takeBack,
                    onBuy: buy,
                    onSupport: SUPPORT_CHAT_ENABLED ? () => openCrisp(viewer.email) : undefined,
                    onInstallTemplates: (templateIds, keepOff) => {
                        const { name } = shown
                        const installing = toast.loading(t('templates.install.started', { name }))
                        void templating.submit(() => installOrganizationTemplatesAction(workspaceId, templateIds, keepOff)).then(result => {
                            toast.dismiss(installing)
                            if (!result.ok) return void toast.error(errorText(result))
                            toast.success(t('templates.install.done', { count: result.installed, name }))
                            if (result.missing.length > 0) toast.error(t('templates.install.missing', { names: formatList(result.missing, locale) }))
                        })
                    },
                }}
            >
                <ClientModels workspaceId={workspaceId} clientName={shown.name} trial={trialEndsAt !== null} />
                <ClientAccess workspaceId={workspaceId} />
                <ClientPrivacy workspaceId={workspaceId} />
                <div id="machine" className="scroll-mt-6">
                    <ClientMachine workspaceName={shown.name} resize={resize} performance={consoleMachinePerformanceOf(workspace)} region={workspace.region} held={machineHeld} unavailable={unavailable} />
                </div>
                <ClientProApps workspaceId={workspaceId} unavailable={unavailable} />
                <ClientReplays workspaceId={workspaceId} />
            </ClientView>
        </>
    )
}

function SpentCredit({ usage, usedMicros, leftMicros }: { usage: Promise<CreditUsage | null>; usedMicros: number; leftMicros: number }) {
    const tErrors = useTranslations('errors')
    const spent = use(usage)
    if (!spent) return <p className="py-10 text-center text-sm text-muted-foreground">{tErrors('loadCreditUsageFailed')}</p>
    return <ClientUsage balance={creditBalance({ budgetMicros: 0, usedMicros, topupMicros: leftMicros }, spent)} usage={spent} />
}
