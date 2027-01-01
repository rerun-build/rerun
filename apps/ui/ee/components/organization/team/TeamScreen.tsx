'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { CopyLine } from '@/components/dialogs/CopyLine'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { resendOrganizationTeamInvitationAction } from '@/ee/actions/organization-team.actions'
import { inviteOrganizationTeamMemberAction, listOrganizationTeamAction, removeOrganizationTeamMemberAction, revokeOrganizationTeamInvitationAction, setOrganizationTeamRoleAction } from '@/ee/actions/organization.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { SendIcon } from '@/lib/icons'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import type { OrganizationRole } from '../types'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { calledName, SCREEN_ROLE, teammatesOf, type Team, type TeamInvite, type Teammate } from './people'
import { TeamView } from './TeamView'

export function TeamScreen({ initial }: { initial: Team }) {
    const t = useTranslations('organization')
    const errorText = useErrorText()
    const { userId, brand } = useConsole()
    const block = useWriteBlock('owner')
    const { data, expect, reload } = useConsoleData<Team>(initial, listOrganizationTeamAction)
    const { submit, change } = useConsoleChange(reload)
    const [link, setLink] = useState<{ email: string; url: string } | null>(null)
    const nameOf = (person: Teammate) => calledName(person, t('people.unknown'))

    const invite = async (email: string, role: OrganizationRole) => {
        const result = await submit(() => inviteOrganizationTeamMemberAction(email, role))
        if (result.ok) track('org_team_invite_sent', { role: SCREEN_ROLE[role], from: 'page' })
        return result
    }

    const changeRole = async (person: Teammate, role: OrganizationRole) => {
        if (role === person.role) return
        const undo = expect(current => ({ ...current, members: current.members.map(member => (member.userId === person.userId ? { ...member, role } : member)) }))
        const result = await change(() => setOrganizationTeamRoleAction(person.userId, role), undo)
        if (!result.ok) return
        track('org_team_role_changed', { role: SCREEN_ROLE[role] })
        toast.success(t(`team.done.${role}`, { name: nameOf(person) }))
    }

    const remove = async (person: Teammate) => {
        const undo = expect(current => ({ ...current, members: current.members.filter(member => member.userId !== person.userId) }))
        const result = await change(() => removeOrganizationTeamMemberAction(person.userId), undo)
        if (!result.ok) return
        track('org_team_member_removed', { role: SCREEN_ROLE[person.role] })
        toast.success(t('team.done.removed', { name: nameOf(person) }))
    }

    const resend = async ({ id, email }: TeamInvite) => {
        const result = await submit(() => resendOrganizationTeamInvitationAction(id))
        if (!result.ok) return void toast.error(errorText(result))
        track('org_team_invite_resent', {})
        if (result.inviteUrl) setLink({ email, url: result.inviteUrl })
        else toast.success(t('team.done.resent', { email }))
    }

    const cancel = async ({ id, email }: TeamInvite) => {
        const undo = expect(current => ({ ...current, invitations: current.invitations.filter(invitation => invitation.id !== id) }))
        const result = await change(() => revokeOrganizationTeamInvitationAction(id), undo)
        if (!result.ok) return
        track('org_team_invite_cancelled', {})
        toast.success(t('team.done.cancelled', { email }))
    }

    return (
        <>
            <TeamView
                organizationName={brand.name}
                people={teammatesOf(data, userId)}
                invites={data.invitations}
                block={block}
                onInvite={invite}
                onRole={(person, role) => void changeRole(person, role)}
                onRemove={person => void remove(person)}
                onResend={invitation => void resend(invitation)}
                onCancel={invitation => void cancel(invitation)}
            />
            <Dialog open={link !== null} onOpenChange={open => !open && setLink(null)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeaderBar icon={SendIcon} title={t('team.menu.resend')} description={t('invite.linkHint', { email: link?.email ?? '' })} />
                    <CopyLine value={link?.url ?? ''} label={t('invite.copyLink')} />
                    <DialogFooter>
                        <Button onClick={() => setLink(null)}>{t('invite.done')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
