'use client'

import { listWorkspaceMembersAction } from '@/app/api/_actions/members.actions'
import { createRoleAction, deleteRoleAction, listRolesAction, renameRoleAction, resetRoleAction, setRolePermissionsAction } from '@/app/api/_actions/roles.actions'
import type { WorkspaceRoleEntry } from '@/app/api/_services/roles.service'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import type { PermissionKey, Role, RoleMember } from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { useGivableRole } from '@/components/settings/roles/useGivableRole'
import { RoleNameDialog } from '@/components/settings/roles/RoleNameDialog'
import { WorkspaceRolesView } from '@/components/settings/roles/WorkspaceRolesView'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useCan } from '@/hooks/useCan'
import { useErrorText } from '@/hooks/useErrorText'
import { useMemberDirectory } from '@/hooks/useMemberProfiles'
import { useSession } from '@/supabase/session/SessionProvider'
import { PERMISSION_KEYS, permissionOpen } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

type Result = { ok: true } | { ok: false; error: string; code?: string }

function roleOf(entry: WorkspaceRoleEntry, organizationName: string | undefined): Role {
    return { id: entry.id, kind: entry.kind, defaultKey: entry.defaultKey, name: entry.name, organizationName, permissions: entry.kind === 'admin' ? [...PERMISSION_KEYS] : entry.permissions }
}

type Naming = { mode: 'create' } | { mode: 'rename'; role: Role } | { mode: 'duplicate'; role: Role }

// The Roles page of the Settings dialog: every member reads it, whoever may write roles changes them,
// each click saved at once.
export function WorkspaceRolesPage() {
    const t = useTranslations('dialogs.roles')
    const errorText = useErrorText()
    const copy = useRoleCopy()
    const canWrite = useCan('members.roles')
    const manager = useWorkspaceManager()
    const features = useWorkspaceFeatures()
    // Only an organization turns features off: what it closed shows, greyed, with its name.
    const closedReason = (key: PermissionKey) => (manager && !permissionOpen(features, key) ? t('closed', { organization: manager.name }) : undefined)
    const { workspace } = useSession()
    const profileOf = useMemberDirectory(workspace?.id)
    const [roles, setRoles] = useState<Role[]>([])
    const [people, setPeople] = useState<Omit<RoleMember, 'photo'>[]>([])
    const [invitedRoleIds, setInvitedRoleIds] = useState<(string | null)[]>([])
    const [naming, setNaming] = useState<Naming | null>(null)
    const [deleting, setDeleting] = useState<Role | null>(null)

    const refresh = useCallback(async () => {
        const [rolesResult, membersResult] = await Promise.all([listRolesAction(), listWorkspaceMembersAction()])
        if (!rolesResult.ok) return toast.error(errorText(rolesResult))
        setRoles(rolesResult.roles.map(entry => roleOf(entry, entry.kind === 'organization' ? manager?.name : undefined)))
        if (!membersResult.ok) return
        setPeople(membersResult.members.map(member => ({ id: member.userId, name: member.name ?? member.email ?? '', email: member.email ?? '', roleId: member.roleId })))
        setInvitedRoleIds(membersResult.invites.map(invite => invite.roleId))
    }, [errorText, manager?.name])
    const members: RoleMember[] = people.map(person => ({ ...person, photo: profileOf(person.id)?.photo ?? null }))

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the roles once as the page opens
        void refresh()
    }, [refresh])

    const settle = async (action: Promise<Result>) => {
        const result = await action
        if (!result.ok) toast.error(errorText(result))
        await refresh()
    }

    const changePermissions = (roleId: string, permissions: PermissionKey[]) => {
        // The list as this page saw it: the server keeps what someone else changed meanwhile.
        const seen = roles.find(role => role.id === roleId)?.permissions
        setRoles(current => current.map(role => (role.id === roleId ? { ...role, permissions } : role)))
        void setRolePermissionsAction(roleId, permissions, seen).then(
            result => {
                if (!result.ok) void settle(Promise.resolve(result))
            },
            () => void refresh(),
        )
    }

    const name = (value: string) => {
        if (!naming) return
        if (naming.mode === 'rename') return void settle(renameRoleAction(naming.role.id, value))
        const permissions = naming.mode === 'duplicate' ? naming.role.permissions : []
        void settle(createRoleAction(value, permissions))
    }

    const remove = (role: Role, replacementId: string | null) => {
        setDeleting(null)
        void settle(deleteRoleAction(role.id, replacementId))
    }

    return (
        <>
            <WorkspaceRolesView
                roles={roles}
                members={members}
                readOnlyReason={canWrite ? undefined : t('readOnly')}
                closedReason={closedReason}
                onPermissionsChange={changePermissions}
                onCreate={() => setNaming({ mode: 'create' })}
                onRename={role => setNaming({ mode: 'rename', role })}
                onDuplicate={role => setNaming({ mode: 'duplicate', role })}
                onReset={role => void settle(resetRoleAction(role.id))}
                onDelete={role => setDeleting(role)}
            />
            <RoleNameDialog
                mode={naming?.mode === 'rename' ? 'rename' : 'create'}
                initialName={naming?.mode === 'rename' ? copy.name(naming.role) : naming?.mode === 'duplicate' ? t('copyName', { name: copy.name(naming.role) }) : ''}
                open={!!naming}
                onOpenChange={open => !open && setNaming(null)}
                onSubmit={name}
            />
            {deleting && <DeleteRoleDialog role={deleting} roles={roles} heldBy={[...members.map(member => member.roleId), ...invitedRoleIds].filter(id => id === deleting.id).length} onCancel={() => setDeleting(null)} onConfirm={remove} />}
        </>
    )
}

// Deleting a role its members or invitations still hold asks which role they get instead, Member unless
// told otherwise, among the roles the viewer may give.
function DeleteRoleDialog({ role, roles, heldBy, onCancel, onConfirm }: { role: Role; roles: Role[]; heldBy: number; onCancel: () => void; onConfirm: (role: Role, replacementId: string | null) => void }) {
    const t = useTranslations('dialogs.roles.deleteDialog')
    const copy = useRoleCopy()
    const { givable } = useGivableRole(roles)
    const others = roles.filter(other => other.id !== role.id && other.kind !== 'admin')
    const [replacementId, setReplacementId] = useState([others.find(other => other.defaultKey === 'member'), ...others].find(other => other && !givable(other))?.id ?? '')
    return (
        <ConfirmDialog
            open
            onOpenChange={open => !open && onCancel()}
            title={t('title', { name: copy.name(role) })}
            description={
                heldBy > 0 ? (
                    <span className="flex flex-col gap-3">
                        <span>{t('heldBy', { count: heldBy })}</span>
                        <Select value={replacementId} onValueChange={setReplacementId}>
                            <SelectTrigger aria-label={t('replacement')} className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {others.map(other => (
                                    <SelectItem key={other.id} value={other.id} disabled={!!givable(other)}>
                                        {copy.name(other)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </span>
                ) : undefined
            }
            confirmLabel={t('confirm')}
            confirmDisabled={heldBy > 0 && !replacementId}
            onConfirm={() => onConfirm(role, heldBy > 0 ? replacementId : null)}
        />
    )
}
