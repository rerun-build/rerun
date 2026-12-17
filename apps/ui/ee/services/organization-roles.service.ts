import 'server-only'

import { readPermissionKeys, ROLE_NAME_MAX, type OrganizationRoleTemplate, type OrganizationRoleTemplateInput, type OrganizationRoleReach, type WorkspaceFeatures } from '@rerun/contracts'

import { AuthorizationError } from '@/app/api/_auth/errors'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { recordAudit } from '@/app/api/_services/audit.service'
import { listWorkspaceRoles, type WorkspaceRoleEntry } from '@/app/api/_services/roles.service'
import { AppError } from '@/lib/i18n/action-error'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { readOrganizationWorkspaces, requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'
import { templateWorkspaces, type TemplateWorkspace } from './organization-templates.service'
import { loadOrganizationDefaults } from './organization-workspace-access.service'

// The roles an organization writes in its console: each is pushed into the workspaces it reaches as a
// role of kind `organization`, which those workspaces give but never change. A change here is written
// into every one of them at once; a workspace it stops reaching loses it, its people becoming Members.

type TemplateInsert = Database['public']['Tables']['organization_role_templates']['Insert']
type TemplateUpdate = Database['public']['Tables']['organization_role_templates']['Update']
type RoleInsert = Database['public']['Tables']['workspace_roles']['Insert']
type RoleUpdate = Database['public']['Tables']['workspace_roles']['Update']
type MemberUpdate = Database['public']['Tables']['workspace_members']['Update']
type InvitationUpdate = Database['public']['Tables']['workspace_invitations']['Update']

const COLUMNS = ['id', 'name', 'permissions', 'reach', 'workspace_ids', 'created_at'] as const

type TemplateRow = { id: string; name: string; permissions: string[]; reach: string; workspace_ids: number[]; created_at: string }

function reachOf(row: Pick<TemplateRow, 'reach' | 'workspace_ids'>, live: ReadonlySet<number>): OrganizationRoleReach {
    return row.reach === 'chosen' ? { kind: 'chosen', workspaceIds: row.workspace_ids.filter(id => live.has(id)) } : { kind: 'all' }
}

function reachToRow(reach: OrganizationRoleReach): Pick<TemplateInsert, 'reach' | 'workspace_ids'> {
    return { reach: reach.kind, workspace_ids: reach.kind === 'chosen' ? [...new Set(reach.workspaceIds)] : [] }
}

function reachedIds(reach: OrganizationRoleReach, live: ReadonlySet<number>): number[] {
    return reach.kind === 'all' ? [...live] : reach.workspaceIds.filter(id => live.has(id))
}

async function liveWorkspaceIds(ctx: OrganizationContext): Promise<Set<number>> {
    return new Set((await readOrganizationWorkspaces(ctx)).map(workspace => workspace.id))
}

type PushedRow = { id: string; workspace_id: number; template_id: string | null }

async function pushedRows(ctx: OrganizationContext, templateIds: string[]): Promise<PushedRow[]> {
    if (templateIds.length === 0) return []
    const { data, error } = await selectAll(ctx.supabase, 'workspace_roles', ['id', 'workspace_id', 'template_id'] as const, { template_id: templateIds })
    if (error) throw new Error(error.message)
    return data ?? []
}

// Members and pending invitations holding each template, across its workspaces.
async function holderCounts(ctx: OrganizationContext, rows: PushedRow[]): Promise<Map<string, number>> {
    const templateOf = new Map(rows.map(row => [row.id, row.template_id as string]))
    const roleIds = [...templateOf.keys()]
    if (roleIds.length === 0) return new Map()
    const [members, invitations] = await Promise.all([
        selectWorkspaceMembers(ctx.supabase, ['role_id'] as const, { role_id: roleIds }),
        selectAll(ctx.supabase, 'workspace_invitations', ['role_id'] as const, { role_id: roleIds, status: 'pending' }),
    ])
    const counts = new Map<string, number>()
    for (const { role_id } of [...(members.data ?? []), ...(invitations.data ?? [])]) {
        const template = role_id ? templateOf.get(role_id) : undefined
        if (template) counts.set(template, (counts.get(template) ?? 0) + 1)
    }
    return counts
}

function toRole(row: TemplateRow, live: ReadonlySet<number>, counts: Map<string, number>): OrganizationRoleTemplate {
    return { id: row.id, name: row.name, permissions: readPermissionKeys(row.permissions), reach: reachOf(row, live), memberCount: counts.get(row.id) ?? 0, createdAt: row.created_at }
}

export async function listOrganizationRoles(ctx: OrganizationContext): Promise<OrganizationRoleTemplate[]> {
    const { data, error } = await selectMany(ctx.supabase, 'organization_role_templates', COLUMNS, { organization_id: ctx.organization.id }, { column: 'created_at', ascending: true })
    if (error) throw new Error(error.message)
    const rows = data ?? []
    const [live, pushed] = await Promise.all([liveWorkspaceIds(ctx), pushedRows(ctx, rows.map(row => row.id))])
    const counts = await holderCounts(ctx, pushed)
    return rows.map(row => toRole(row, live, counts))
}

async function loadOrganizationRole(ctx: OrganizationContext, roleId: string): Promise<OrganizationRoleTemplate> {
    const role = (await listOrganizationRoles(ctx)).find(candidate => candidate.id === roleId)
    if (!role) throw new AuthorizationError('roleNotFound')
    return role
}

// Another organization's role answers like one that does not exist.
async function requireTemplate(ctx: OrganizationContext, roleId: string): Promise<TemplateRow> {
    const { data } = await selectMaybeSingle(ctx.supabase, 'organization_role_templates', COLUMNS, { id: roleId, organization_id: ctx.organization.id })
    if (!data) throw new AuthorizationError('roleNotFound')
    return data
}

type CleanInput = { name: string; permissions: string[]; reach: OrganizationRoleReach }

// A list names workspaces of this organization only, and two roles of one organization never share a name.
async function cleanInput(ctx: OrganizationContext, input: OrganizationRoleTemplateInput, except?: string): Promise<CleanInput> {
    const name = input.name.trim().replace(/\s+/g, ' ')
    if (!name || name.length > ROLE_NAME_MAX) throw new AppError('roleNameInvalid')
    const { data: others } = await selectAll(ctx.supabase, 'organization_role_templates', ['id', 'name'] as const, { organization_id: ctx.organization.id })
    if ((others ?? []).some(other => other.id !== except && other.name.toLowerCase() === name.toLowerCase())) throw new AppError('roleNameTaken')
    if (input.reach.kind === 'chosen') {
        const live = await liveWorkspaceIds(ctx)
        if (input.reach.workspaceIds.some(id => !live.has(id))) throw new AuthorizationError('workspaceNotFound')
    }
    return { name, permissions: readPermissionKeys(input.permissions), reach: input.reach }
}

// The role a workspace's people fall back on when an organization's role leaves it.
async function memberRoleId(ctx: OrganizationContext, workspaceId: number): Promise<string> {
    const roles = await listWorkspaceRoles(ctx.supabase, workspaceId)
    const member = roles.find(role => role.defaultKey === 'member')
    if (!member) throw new Error(`Workspace ${workspaceId} has no Member role`)
    return member.id
}

async function withdraw(ctx: OrganizationContext, rows: PushedRow[], name: string): Promise<void> {
    for (const row of rows) {
        const fallback = await memberRoleId(ctx, row.workspace_id)
        const [members, invitations] = await Promise.all([
            ctx.supabase.from('workspace_members').update<MemberUpdate>({ role_id: fallback }).eq('workspace_id', row.workspace_id).eq('role_id', row.id),
            ctx.supabase.from('workspace_invitations').update<InvitationUpdate>({ role_id: fallback }).eq('workspace_id', row.workspace_id).eq('role_id', row.id),
        ])
        const moveError = members.error ?? invitations.error
        if (moveError) throw new Error(moveError.message)
        const { error } = await ctx.supabase.from('workspace_roles').delete().eq('id', row.id).eq('workspace_id', row.workspace_id)
        if (error) throw new Error(error.message)
        void recordAudit(row.workspace_id, { kind: 'organization' }, { action: 'roleDeleted', target: name, after: 'Member' })
    }
}

// The workspaces that hold it get its new version, the others it now reaches get it.
async function writeInto(ctx: OrganizationContext, templateId: string, role: Pick<CleanInput, 'name' | 'permissions'>, workspaceIds: number[]): Promise<void> {
    if (workspaceIds.length === 0) return
    const now = new Date().toISOString()
    const { error: updateError } = await ctx.supabase
        .from('workspace_roles')
        .update<RoleUpdate>({ name: role.name, permissions: role.permissions, updated_at: now })
        .eq('template_id', templateId)
        .in('workspace_id', workspaceIds)
    if (updateError) throw new Error(updateError.message)
    const { error } = await ctx.supabase
        .from('workspace_roles')
        .upsert<RoleInsert>(
            workspaceIds.map(workspaceId => ({ workspace_id: workspaceId, kind: 'organization', name: role.name, permissions: role.permissions, template_id: templateId })),
            { onConflict: 'workspace_id,template_id', ignoreDuplicates: true },
        )
    if (error) throw new Error(error.message)
}

// Every workspace the role reaches holds it as it is now, and only those.
async function push(ctx: OrganizationContext, templateId: string, role: CleanInput): Promise<void> {
    const live = await liveWorkspaceIds(ctx)
    const targets = reachedIds(role.reach, live)
    await writeInto(ctx, templateId, role, targets)
    const reached = new Set(targets)
    await withdraw(
        ctx,
        (await pushedRows(ctx, [templateId])).filter(row => !reached.has(row.workspace_id)),
        role.name,
    )
}

export async function createOrganizationRole(ctx: OrganizationContext, input: OrganizationRoleTemplateInput): Promise<OrganizationRoleTemplate> {
    const role = await cleanInput(ctx, input)
    const { data, error } = await ctx.supabase
        .from('organization_role_templates')
        .insert<TemplateInsert>({ organization_id: ctx.organization.id, name: role.name, permissions: role.permissions, ...reachToRow(role.reach) })
        .select('id')
        .single()
    if (error || !data) throw new Error(error?.message ?? 'Could not create the role')
    await push(ctx, data.id, role)
    return loadOrganizationRole(ctx, data.id)
}

export async function updateOrganizationRole(ctx: OrganizationContext, roleId: string, input: OrganizationRoleTemplateInput): Promise<OrganizationRoleTemplate> {
    const row = await requireTemplate(ctx, roleId)
    const role = await cleanInput(ctx, input, row.id)
    const { error } = await ctx.supabase
        .from('organization_role_templates')
        .update<TemplateUpdate>({ name: role.name, permissions: role.permissions, ...reachToRow(role.reach), updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
    await push(ctx, row.id, role)
    return loadOrganizationRole(ctx, row.id)
}

// Its people become Members in every workspace, then the role goes away everywhere.
export async function deleteOrganizationRole(ctx: OrganizationContext, roleId: string): Promise<void> {
    const row = await requireTemplate(ctx, roleId)
    await withdraw(ctx, await pushedRows(ctx, [row.id]), row.name)
    const { error } = await ctx.supabase.from('organization_role_templates').delete().eq('id', row.id).eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
}

// A workspace just made holds every role that reaches all of them.
export async function pushOrganizationRolesInto(ctx: OrganizationContext, workspaceId: number): Promise<void> {
    const { data, error } = await selectAll(ctx.supabase, 'organization_role_templates', COLUMNS, { organization_id: ctx.organization.id })
    if (error) throw new Error(error.message)
    for (const row of data ?? []) {
        if (row.reach === 'all' || row.workspace_ids.includes(workspaceId)) await writeInto(ctx, row.id, { name: row.name, permissions: readPermissionKeys(row.permissions) }, [workspaceId])
    }
}

export async function listOrganizationWorkspaceRoles(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceRoleEntry[]> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    return listWorkspaceRoles(ctx.supabase, workspaceId)
}

// What the console's Roles page reads: the roles, the workspaces they may reach, and the features the
// organization's defaults turn off, whose permissions it shows greyed.
export type ConsoleRoles = { roles: OrganizationRoleTemplate[]; workspaces: TemplateWorkspace[]; features: WorkspaceFeatures }

export async function loadConsoleRoles(ctx: OrganizationContext): Promise<ConsoleRoles> {
    const [roles, workspaces, defaults] = await Promise.all([listOrganizationRoles(ctx), templateWorkspaces(ctx), loadOrganizationDefaults(ctx)])
    return { roles, workspaces, features: defaults.features }
}
