'use client'

import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

import { archiveOrganizationWorkspaceAction, deleteOrganizationWorkspaceAction, readOrganizationWorkspaceInvitationUrlAction, resendOrganizationWorkspaceInvitationAction, restartOrganizationWorkspaceAction, restoreOrganizationWorkspaceAction } from '@/ee/actions/organization.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { writeClipboard } from '@/lib/use-copy'
import { clearTabWorkspace, readTabWorkspace } from '@/lib/workspace/tab-workspace'

import { attempt } from '../attempt'
import { useConsole } from '../ConsoleProvider'
import type { ConsoleWorkspace } from '../types'
import { useConsoleChange } from '../useConsoleChange'
import { useOpenClient } from '../useOpenClient'

export type ClientChange = 'open' | 'resend' | 'copyLink' | 'archive' | 'restore' | 'restart' | 'delete'
export type PendingChange = { change: ClientChange; id: number }

type Client = Pick<ConsoleWorkspace, 'id' | 'name'>
type Invited = Pick<ConsoleWorkspace, 'id' | 'pendingAdmin'>

// What the list and the page of a client both do to one, one change at a time.
export function useClientChanges(reload: () => Promise<unknown>, from: 'list' | 'client') {
    const t = useTranslations('organization')
    const router = useRouter()
    const { reload: reloadConsole } = useConsole()
    const { pending, run } = useConsoleChange<`${ClientChange}:${number}`>(reload)
    const open = useOpenClient(run, from, id => `open:${id}` as const)
    const [change, id] = pending?.split(':') ?? []

    const resend = ({ id, pendingAdmin }: Invited) => {
        if (!pendingAdmin) return
        const { invitationId, email } = pendingAdmin
        void run(`resend:${id}`, () => resendOrganizationWorkspaceInvitationAction(id, invitationId), { done: () => toast.success(t('people.resent', { email })) })
    }

    const copyLink = ({ id, pendingAdmin }: Invited) => {
        if (!pendingAdmin) return
        // Handed to the clipboard before it is read: Safari only copies within the click.
        const copy = async () => {
            const reading = attempt(() => readOrganizationWorkspaceInvitationUrlAction(id, pendingAdmin.invitationId))
            // A refusal rejects it, which leaves the clipboard as it was.
            const link = reading.then(result => (result.ok ? result.inviteUrl : Promise.reject(new Error('refused'))))
            const [result, [written]] = await Promise.all([reading, Promise.allSettled([writeClipboard(link)])])
            if (result.ok && written.status === 'rejected') throw written.reason
            return result
        }
        void run(`copyLink:${id}`, copy, { done: () => toast.success(t('people.linkCopied')) })
    }

    // A tab still on it would open the app on a workspace that is gone.
    const leaveDeleted = ({ id, name }: Client) => {
        const list = CONSOLE_SECTIONS.workspaces!
        toast.success(t('danger.deleted', { name }))
        void reloadConsole()
        if (readTabWorkspace() !== id) return router.push(list)
        clearTabWorkspace()
        window.location.assign(list)
    }

    return {
        pending: change ? ({ change: change as ClientChange, id: Number(id) } satisfies PendingChange) : null,
        open,
        resend,
        copyLink,
        archive: ({ id, name }: Client) => void run(`archive:${id}`, () => archiveOrganizationWorkspaceAction(id), { done: () => toast.success(t('danger.archived', { name })) }),
        // The server may open one more place on its own: it alone says the plan is full.
        restore: ({ id, name }: Client, onFull: () => void) =>
            void run(`restore:${id}`, () => restoreOrganizationWorkspaceAction(id), {
                done: () => toast.success(t('danger.restoring', { name })),
                refused: ({ code }) => {
                    if (code !== 'organizationWorkspaceLimit') return false
                    onFull()
                    return true
                },
            }),
        restart: ({ id }: Client) => void run(`restart:${id}`, () => restartOrganizationWorkspaceAction(id), { done: () => toast.success(t('machine.restarting')) }),
        remove: (client: Client) => void run(`delete:${client.id}`, () => deleteOrganizationWorkspaceAction(client.id), { leave: () => leaveDeleted(client) }),
    }
}
