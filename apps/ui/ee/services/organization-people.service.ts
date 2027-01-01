import 'server-only'

import { isDefaultRoleKey, type OrganizationRoleTemplate, type WorkspaceFeatures, type WorkspaceRoleKind } from '@rerun/contracts'
import type { User } from '@supabase/supabase-js'

import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { batchesOf } from '@/ee/lib/organizations/batches'
import { accountLabel } from '@/lib/auth/placeholder-email'
import { displayNameOf, readProfile } from '@/lib/auth/user-profile'
import { failure, type ActionFailure } from '@/lib/i18n/action-error'
import { selectAll } from '@/supabase/supabase-helpers'

import { readOrganizationWorkspaces, requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'
import { setOrganizationWorkspaceMemberRole } from './organization-members.service'
import { listOrganizationRoles, listOrganizationWorkspaceRoles, loadOrganizationRole, updateOrganizationRole } from './organization-roles.service'
import { loadOrganizationDefaults } from './organization-workspace-access.service'

// The people of every client, without the organization's own team, and the role each one holds there.

// `ref` names a role the same way in every client: `admin`, the key of a default role, the id of a role of the
// organization, or the id of one the client wrote for itself.
export type HeldRole = { ref: string; kind: WorkspaceRoleKind; name: string | null }

// `id` is the account, or the invitation of someone who has not joined yet.
export type ClientPerson = { id: string; workspaceId: number; name: string; email: string | null; photo: string | null; role: HeldRole; lastAdmin: boolean; invited: boolean }

type RoleClient = { id: number; name: string | null; iconUrl: string | null }

// What the console's Roles pages read. `features` is what the default profile leaves open: a permission it
// turns off says so.
export type ConsoleRoles = { roles: OrganizationRoleTemplate[]; people: ClientPerson[]; clients: RoleClient[]; features: WorkspaceFeatures }

type RoleRow = Pick<Database['public']['Tables']['workspace_roles']['Row'], 'id' | 'kind' | 'default_key' | 'name' | 'template_id'>
type HolderRow = { workspace_id: number; role: 'admin' | 'member'; role_id: string | null }
type Identity = { name: string | null; email: string | null; photo: string | null }

const ADMIN: HeldRole = { ref: 'admin', kind: 'admin', name: null }
const MEMBER: HeldRole = { ref: 'member', kind: 'default', name: null }

function heldRoleOf(row: RoleRow): HeldRole {
    if (row.kind === 'admin') return ADMIN
    if (isDefaultRoleKey(row.default_key)) return { ref: row.default_key, kind: 'default', name: row.name }
    return { ref: row.template_id ?? row.id, kind: row.kind as WorkspaceRoleKind, name: row.name }
}

type Read<Row> = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>

async function readByBatches<Id, Row>(ids: Id[], read: (ids: Id[]) => Read<Row>): Promise<Row[]> {
    const answers = await Promise.all(batchesOf(ids).map(read))
    return answers.flatMap(({ data, error }) => {
        if (error) throw new Error(error.message)
        return data ?? []
    })
}

const metadataOf = (stored: unknown) => (stored ?? {}) as User['user_metadata']

async function readIdentities({ supabase }: OrganizationContext, userIds: string[]): Promise<Map<string, Identity>> {
    const rows = await readByBatches(userIds, ids => supabase.rpc('user_identities', { p_user_ids: ids }))
    return new Map(
        rows.map(({ id, email, user_metadata, app_metadata }) => {
            const account = { email: email ?? undefined, user_metadata: metadataOf(user_metadata), app_metadata: metadataOf(app_metadata) }
            return [id, { name: displayNameOf(account), email: accountLabel(account.email?.toLowerCase()), photo: readProfile(account).avatarUrl }]
        }),
    )
}

async function readPeople(ctx: OrganizationContext, workspaceIds: number[]): Promise<ClientPerson[]> {
    const { supabase } = ctx
    const [members, invitations, roles] = await Promise.all([
        readByBatches(workspaceIds, ids => selectWorkspaceMembers(supabase, ['user_id', 'workspace_id', 'role', 'role_id'] as const, { workspace_id: ids })),
        readByBatches(workspaceIds, ids => selectAll(supabase, 'workspace_invitations', ['id', 'email', 'workspace_id', 'role', 'role_id'] as const, { workspace_id: ids, status: 'pending' })),
        readByBatches(workspaceIds, ids => selectAll(supabase, 'workspace_roles', ['id', 'kind', 'default_key', 'name', 'template_id'] as const, { workspace_id: ids })),
    ])
    const identities = await readIdentities(ctx, [...new Set(members.map(member => member.user_id))])
    const roleById = new Map(roles.map(row => [row.id, heldRoleOf(row)]))
    const roleOf = (row: HolderRow): HeldRole => (row.role_id ? roleById.get(row.role_id) : undefined) ?? (row.role === 'admin' ? ADMIN : MEMBER)

    const admins = new Map<number, number>()
    for (const member of members) if (roleOf(member).kind === 'admin') admins.set(member.workspace_id, (admins.get(member.workspace_id) ?? 0) + 1)

    const joined = members.map((member): ClientPerson => {
        const role = roleOf(member)
        const identity = identities.get(member.user_id)
        const email = identity?.email ?? null
        return { id: member.user_id, workspaceId: member.workspace_id, name: identity?.name ?? email ?? '', email, photo: identity?.photo ?? null, role, lastAdmin: role.kind === 'admin' && admins.get(member.workspace_id) === 1, invited: false }
    })
    const invited = invitations.map((invitation): ClientPerson => ({ id: invitation.id, workspaceId: invitation.workspace_id, name: invitation.email, email: invitation.email, photo: null, role: roleOf(invitation), lastAdmin: false, invited: true }))
    return [...joined, ...invited]
}

export async function loadConsoleRoles(ctx: OrganizationContext): Promise<ConsoleRoles> {
    const workspaces = await readOrganizationWorkspaces(ctx)
    const [roles, people, defaults] = await Promise.all([listOrganizationRoles(ctx), readPeople(ctx, workspaces.map(workspace => workspace.id)), loadOrganizationDefaults(ctx)])
    return { roles, people, clients: workspaces.map(({ id, name, icon_url }) => ({ id, name, iconUrl: icon_url })), features: defaults.features }
}

type Change = { ok: true } | ActionFailure

// A role kept to some clients reaches every one of them as soon as it is given where it was not. Who it is
// given to is checked first: a refusal never leaves the role wider than it was.
export async function giveOrganizationRole(ctx: OrganizationContext, workspaceId: number, userId: string, roleId: string): Promise<Change> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const role = await loadOrganizationRole(ctx, roleId)
    const person = (await readPeople(ctx, [workspaceId])).find(({ id, invited }) => id === userId && !invited)
    if (!person) return failure('userNotMember')
    if (person.lastAdmin) return failure('needsAdmin')
    const { name, permissions, reach } = role
    if (reach.kind === 'chosen' && !reach.workspaceIds.includes(workspaceId)) await updateOrganizationRole(ctx, roleId, { name, permissions, reach: { kind: 'all' } })
    return setOrganizationWorkspaceMemberRole(ctx, workspaceId, userId, roleId)
}

export async function makeOrganizationPersonMember(ctx: OrganizationContext, workspaceId: number, userId: string): Promise<Change> {
    const roles = await listOrganizationWorkspaceRoles(ctx, workspaceId)
    return setOrganizationWorkspaceMemberRole(ctx, workspaceId, userId, roles.find(role => role.defaultKey === 'member')?.id ?? 'member')
}
