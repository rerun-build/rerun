'use client'

import { useErrorText } from '@/hooks/useErrorText'
import {
    inviteToWorkspaceAction,
    listWorkspaceMembersAction,
    removeMemberAction,
    revokeInvitationAction,
    setMemberBoxScopeAction,
    type WorkspaceInviteRow,
    type WorkspaceMember,
} from '@/app/api/_actions/members.actions'
import { grantSpaceAccessAction, listMemberAccessAction, revokeSpaceAccessAction, setSpaceVisibilityAction, type MemberBoxAccess } from '@/app/api/_actions/space-access.actions'
import type { BoxAccess } from '@/app/api/_auth/access'
import type { BoxScope } from '@/app/api/_auth/box-scope'
import { WorkspaceMembersView, type OpenedMember } from '@/components/dialogs/WorkspaceMembersView'
import { useMemberDirectory } from '@/hooks/useMemberProfiles'
import { syncBoardGrant, syncBoardVisibility } from '@/lib/board/sync-space-access'
import { listRolesAction, setMemberRoleIdAction } from '@/app/api/_actions/roles.actions'
import type { Role } from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { useSession } from '@/supabase/session/SessionProvider'
import { PERMISSION_KEYS } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

type Result = { ok: true } | { ok: false; error: string }

// The Members page of the Settings dialog: who is in the workspace, their role and their Boxes.
export function WorkspaceMembersPage() {
    const t = useTranslations('dialogs.members')
    const errorText = useErrorText()
    const [members, setMembers] = useState<WorkspaceMember[]>([])
    const [inviteLink, setInviteLink] = useState<{ email: string; url: string } | null>(null)
    const [invites, setInvites] = useState<WorkspaceInviteRow[]>([])
    const [currentUserId, setCurrentUserId] = useState<string | null>(null)
    const [roles, setRoles] = useState<Role[]>([])
    const roleCopy = useRoleCopy()
    const [loading, setLoading] = useState(true)
    const [busy, setBusy] = useState(false)
    const [opened, setOpened] = useState<OpenedMember | null>(null)
    const { workspace } = useSession()
    const profileOf = useMemberDirectory(workspace?.id)

    const refresh = useCallback(async () => {
        const [result, rolesResult] = await Promise.all([listWorkspaceMembersAction(), listRolesAction()])
        if (rolesResult.ok) setRoles(rolesResult.roles.map(role => ({ ...role, permissions: role.kind === 'admin' ? [...PERMISSION_KEYS] : role.permissions })))
        if (!result.ok) {
            toast.error(errorText(result))
            setLoading(false)
            return
        }
        setMembers(result.members)
        setInvites(result.invites)
        setCurrentUserId(result.currentUserId)
        setLoading(false)
    }, [errorText])

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list once as the page opens
        void refresh()
    }, [refresh])

    const loadAccess = useCallback(async (member: WorkspaceMember) => {
        const result = await listMemberAccessAction(member.userId)
        if (!result.ok) {
            toast.error(errorText(result))
            setOpened(current => (current?.member.userId === member.userId ? null : current))
            return
        }
        setOpened(current => (current?.member.userId === member.userId ? { member, access: result } : current))
    }, [errorText])

    const openMember = (member: WorkspaceMember) => {
        setOpened({ member, access: null })
        void loadAccess(member)
    }

    // Every change made from the drill-in reads the person's Boxes again: one level moved can
    // change where another comes from.
    const changeAccess = async (member: WorkspaceMember, action: () => Promise<Result>) => {
        if (busy) return
        setBusy(true)
        const result = await action()
        if (!result.ok) toast.error(errorText(result))
        await loadAccess(member)
        setBusy(false)
    }

    const changeScope = (member: WorkspaceMember, scope: BoxScope) =>
        changeAccess(member, async () => {
            const result = await setMemberBoxScopeAction(member.userId, scope)
            if (result.ok) setMembers(current => current.map(m => (m.userId === member.userId ? { ...m, boxScope: scope } : m)))
            return result
        })

    const changeLevel = (member: WorkspaceMember, box: MemberBoxAccess, level: BoxAccess) =>
        changeAccess(member, async () => {
            const result = level === 'none' ? await revokeSpaceAccessAction(box.spaceId, member.userId) : await grantSpaceAccessAction(box.spaceId, [member.userId], level)
            if (result.ok) syncBoardGrant(box.spaceId, member.userId, level === 'none' ? null : level)
            return result
        })

    // Named first, so the person never loses the Box between the two writes.
    const restrictBox = (member: WorkspaceMember, box: MemberBoxAccess) =>
        changeAccess(member, async () => {
            if (box.source !== 'assigned') {
                const granted = await grantSpaceAccessAction(box.spaceId, [member.userId], 'use')
                if (!granted.ok) return granted
                syncBoardGrant(box.spaceId, member.userId, 'use')
            }
            const restricted = await setSpaceVisibilityAction(box.spaceId, 'restricted')
            if (restricted.ok) syncBoardVisibility(box.spaceId, 'restricted')
            return restricted
        })

    const invite = async (email: string, boxScope: BoxScope, roleId: string | undefined) => {
        const result = await inviteToWorkspaceAction(email, boxScope, roleId)
        if (!result.ok) {
            toast.error(errorText(result))
            return false
        }
        if (result.inviteUrl) setInviteLink({ email, url: result.inviteUrl })
        else toast.success(t('invite.sent', { email }))
        refresh()
        return true
    }

    const run = async (action: () => Promise<Result>, success?: string) => {
        if (busy) return
        setBusy(true)
        const result = await action()
        setBusy(false)
        if (!result.ok) return toast.error(errorText(result))
        if (success) toast.success(success)
        refresh()
    }

    const label = (member: WorkspaceMember) => member.email ?? t('fallbackLabel')

    return (
        <WorkspaceMembersView
            loading={loading}
            members={members}
            invites={invites}
            currentUserId={currentUserId}
            roles={roles}
            maxSeats={workspace?.max_seats ?? null}
            inviteLink={inviteLink}
            busy={busy}
            profileOf={profileOf}
            onInvite={invite}
            onRoleChange={(member, roleId) => {
                const role = roles.find(option => option.id === roleId)
                void run(() => setMemberRoleIdAction(member.userId, roleId), role ? t('nowRole', { name: label(member), role: roleCopy.name(role) }) : undefined)
            }}
            onRemove={member => run(() => removeMemberAction(member.userId), t('removed', { name: label(member) }))}
            onRevoke={inv => run(() => revokeInvitationAction(inv.id))}
            opened={opened}
            onOpenMember={openMember}
            onCloseMember={() => setOpened(null)}
            onScopeChange={changeScope}
            onBoxLevelChange={changeLevel}
            onRestrictBox={restrictBox}
        />
    )
}
