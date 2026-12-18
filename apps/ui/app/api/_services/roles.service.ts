import 'server-only'

import { PERMISSION_KEYS, ROLE_NAME_MAX, DEFAULT_ROLE_KEYS, DEFAULT_ROLE_PERMISSIONS, grantsWithin, isDefaultRoleKey, legacyRoleOf, readPermissionKeys, rolePermissions, type DefaultRoleKey, type PermissionKey, type WorkspaceRoleKind } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import { contextPermissions, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { countWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { recordAudit, type AuditBy } from '@/app/api/_services/audit.service'
import { resolveMemberIdentities } from '@/app/api/_services/members.service'
import { roleLabelOf } from '@/lib/auth/role-permissions'
import { failure, type ActionFailure } from '@/lib/i18n/action-error'
import { emitMemberEvent } from '@/lib/webhooks/hub-events'
import { selectAll, selectCount, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type RoleInsert = Database['public']['Tables']['workspace_roles']['Insert']
type RoleUpdate = Database['public']['Tables']['workspace_roles']['Update']
type MemberUpdate = Database['public']['Tables']['workspace_members']['Update']

export const ROLE_COLUMNS = ['id', 'kind', 'default_key', 'name', 'permissions', 'template_id', 'created_at'] as const

export type WorkspaceRoleEntry = { id: string; kind: WorkspaceRoleKind; defaultKey: DefaultRoleKey | null; name: string | null; permissions: PermissionKey[]; templateId: string | null }

type RoleRow = { id: string; kind: string; default_key: string | null; name: string | null; permissions: string[]; template_id: string | null; created_at: string }

const KIND_ORDER: Record<WorkspaceRoleKind, number> = { admin: 0, default: 1, custom: 2, organization: 3 }

function entryOf(row: RoleRow): WorkspaceRoleEntry {
    const kind = row.kind as WorkspaceRoleKind
    return { id: row.id, kind, defaultKey: isDefaultRoleKey(row.default_key) ? row.default_key : null, name: row.name, permissions: kind === 'admin' ? [] : readPermissionKeys(row.permissions), templateId: row.template_id }
}

function byPlace(a: RoleRow, b: RoleRow): number {
    const kinds = KIND_ORDER[a.kind as WorkspaceRoleKind] - KIND_ORDER[b.kind as WorkspaceRoleKind]
    if (kinds !== 0) return kinds
    if (a.kind === 'default') return DEFAULT_ROLE_KEYS.indexOf(a.default_key as DefaultRoleKey) - DEFAULT_ROLE_KEYS.indexOf(b.default_key as DefaultRoleKey)
    return a.created_at.localeCompare(b.created_at)
}

// Admin first, the default roles in their order, then the ones the workspace and its organization wrote.
export function orderedRoles(rows: readonly RoleRow[]): WorkspaceRoleEntry[] {
    return [...rows].sort(byPlace).map(entryOf)
}

export async function listWorkspaceRoles(supabase: Client, workspaceId: number): Promise<WorkspaceRoleEntry[]> {
    const { data, error } = await selectAll(supabase, 'workspace_roles', ROLE_COLUMNS, { workspace_id: workspaceId })
    if (error) throw new Error(`Could not read the roles: ${error.message}`)
    return orderedRoles(data ?? [])
}

async function readRole(supabase: Client, workspaceId: number, roleId: string): Promise<WorkspaceRoleEntry | null> {
    const { data } = await selectMaybeSingle(supabase, 'workspace_roles', ROLE_COLUMNS, { id: roleId, workspace_id: workspaceId })
    return data ? entryOf(data) : null
}

const grants = (role: WorkspaceRoleEntry) => rolePermissions(role)

// Who writes roles or gives them: a member of the workspace, or the organization that runs it and Rerun's
// back office, which act as its Admin (`selfId` null: they hold no membership there).
export type RoleEditor = { supabase: Client; workspaceId: number; selfId: string | null; held: ReadonlySet<PermissionKey>; isAdmin: boolean; by: AuditBy }

async function editorOf(ctx: WorkspaceContext): Promise<RoleEditor> {
    const own = ctx.roleId ? await readRole(ctx.supabase, ctx.workspace.id, ctx.roleId) : null
    return { supabase: ctx.supabase, workspaceId: ctx.workspace.id, selfId: ctx.userId, held: contextPermissions(ctx), isAdmin: own?.kind === 'admin', by: { kind: 'member', userId: ctx.userId } }
}

export function adminEditor(supabase: Client, workspaceId: number, by: AuditBy): RoleEditor {
    return { supabase, workspaceId, selfId: null, held: new Set(PERMISSION_KEYS), isAdmin: true, by }
}

// No escalation: whoever writes a role only touches the permissions they hold themselves.
function changesWithin(editor: RoleEditor, before: Iterable<PermissionKey>, after: Iterable<PermissionKey>): boolean {
    if (editor.isAdmin) return true
    const was = new Set(before)
    const now = new Set(after)
    const touched = [...now].filter(key => !was.has(key)).concat([...was].filter(key => !now.has(key)))
    return grantsWithin(editor.held, touched)
}

function cleanName(raw: string): string | null {
    const name = raw.trim().replace(/\s+/g, ' ')
    return name.length > 0 && name.length <= ROLE_NAME_MAX ? name : null
}

async function nameTaken(supabase: Client, workspaceId: number, name: string, except?: string): Promise<boolean> {
    const roles = await listWorkspaceRoles(supabase, workspaceId)
    return roles.some(role => role.id !== except && roleLabelOf(role).toLowerCase() === name.toLowerCase())
}

type RoleResult = { ok: true; role: WorkspaceRoleEntry } | ActionFailure
type Change = { ok: true } | ActionFailure

export async function createRole(ctx: WorkspaceContext, rawName: string, rawPermissions: readonly string[]): Promise<RoleResult> {
    const editor = await editorOf(ctx)
    const name = cleanName(rawName)
    if (!name) return failure('roleNameInvalid')
    if (await nameTaken(ctx.supabase, ctx.workspace.id, name)) return failure('roleNameTaken')
    const permissions = readPermissionKeys(rawPermissions)
    if (!changesWithin(editor, [], permissions)) return failure('missingPermission')

    const { data, error } = await ctx.supabase
        .from('workspace_roles')
        .insert<RoleInsert>({ workspace_id: ctx.workspace.id, kind: 'custom', name, permissions })
        .select(ROLE_COLUMNS.join(', '))
        .single<RoleRow>()
    if (error || !data) return { ok: false, error: error?.message ?? 'Could not create the role' }
    void recordAudit(ctx.workspace.id, editor.by, { action: 'roleCreated', target: name })
    return { ok: true, role: entryOf(data) }
}

async function editableRole(editor: RoleEditor, roleId: string): Promise<WorkspaceRoleEntry | ActionFailure> {
    const role = await readRole(editor.supabase, editor.workspaceId, roleId)
    if (!role) return failure('roleNotFound')
    if (role.kind === 'admin' || role.kind === 'organization') return failure('roleLocked')
    return role
}

async function writeRole(editor: RoleEditor, role: WorkspaceRoleEntry, update: RoleUpdate): Promise<Change> {
    const { error } = await editor.supabase
        .from('workspace_roles')
        .update<RoleUpdate>({ ...update, updated_at: new Date().toISOString() })
        .eq('id', role.id)
        .eq('workspace_id', editor.workspaceId)
    return error ? { ok: false, error: error.message } : { ok: true }
}

// What an editor changed since the list they saw, laid over the role as it is now: a change another
// editor made meanwhile is kept, never written back over.
function mergedChange(current: readonly PermissionKey[], seen: readonly PermissionKey[], sent: readonly PermissionKey[]): PermissionKey[] {
    const before = new Set(seen)
    const after = new Set(sent)
    const removed = new Set(seen.filter(key => !after.has(key)))
    return [...new Set([...current.filter(key => !removed.has(key)), ...sent.filter(key => !before.has(key))])]
}

// `rawSeen`: the list the editor's page held before this change, when it says it.
export async function setRolePermissions(ctx: WorkspaceContext, roleId: string, rawPermissions: readonly string[], rawSeen?: readonly string[]): Promise<Change> {
    const editor = await editorOf(ctx)
    const role = await editableRole(editor, roleId)
    if ('ok' in role) return role
    const sent = readPermissionKeys(rawPermissions)
    const permissions = rawSeen ? mergedChange(role.permissions, readPermissionKeys(rawSeen), sent) : sent
    if (!changesWithin(editor, role.permissions, permissions)) return failure('missingPermission')
    const written = await writeRole(editor, role, { permissions })
    if (written.ok) void recordAudit(ctx.workspace.id, editor.by, { action: 'roleUpdated', target: roleLabelOf(role), before: role.permissions.join(', '), after: permissions.join(', ') })
    return written
}

export async function renameRole(ctx: WorkspaceContext, roleId: string, rawName: string): Promise<Change> {
    const editor = await editorOf(ctx)
    const role = await editableRole(editor, roleId)
    if ('ok' in role) return role
    const name = cleanName(rawName)
    if (!name) return failure('roleNameInvalid')
    if (await nameTaken(ctx.supabase, ctx.workspace.id, name, role.id)) return failure('roleNameTaken')
    const written = await writeRole(editor, role, { name })
    if (written.ok) void recordAudit(ctx.workspace.id, editor.by, { action: 'roleRenamed', target: name, before: roleLabelOf(role), after: name })
    return written
}

// A default role goes back to the permissions and the name the app gives it.
export async function resetRole(ctx: WorkspaceContext, roleId: string): Promise<Change> {
    const editor = await editorOf(ctx)
    const role = await editableRole(editor, roleId)
    if ('ok' in role) return role
    if (role.kind !== 'default' || !role.defaultKey) return failure('roleLocked')
    const permissions = [...DEFAULT_ROLE_PERMISSIONS[role.defaultKey]]
    if (!changesWithin(editor, role.permissions, permissions)) return failure('missingPermission')
    const written = await writeRole(editor, role, { permissions, name: null })
    if (written.ok) void recordAudit(ctx.workspace.id, editor.by, { action: 'roleUpdated', target: roleLabelOf({ ...role, name: null }), before: role.permissions.join(', '), after: permissions.join(', ') })
    return written
}

// Only someone who could hold a role gives it: Admin alone gives Admin, and nobody gives more than they hold.
function canGive(editor: RoleEditor, role: WorkspaceRoleEntry): boolean {
    if (editor.isAdmin) return true
    return role.kind !== 'admin' && grantsWithin(editor.held, grants(role))
}

// The members and the pending invitations a role is held by.
async function holdersOf(supabase: Client, workspaceId: number, roleId: string): Promise<number> {
    const [{ data: members }, { data: invitations }] = await Promise.all([
        countWorkspaceMembers(supabase, { workspace_id: workspaceId, role_id: roleId }),
        selectCount(supabase, 'workspace_invitations', { workspace_id: workspaceId, role_id: roleId, status: 'pending' }),
    ])
    return (members ?? 0) + (invitations ?? 0)
}

// A role of the workspace's own goes away once its people have another one, given in the same step. A
// role nobody holds needs no replacement.
export async function deleteRole(ctx: WorkspaceContext, roleId: string, replacementId: string | null): Promise<Change> {
    const editor = await editorOf(ctx)
    const role = await readRole(ctx.supabase, ctx.workspace.id, roleId)
    if (!role) return failure('roleNotFound')
    if (role.kind !== 'custom') return failure('roleNotDeletable')
    const held = (await holdersOf(ctx.supabase, ctx.workspace.id, role.id)) > 0
    const replacement = held && replacementId && replacementId !== roleId ? await readRole(ctx.supabase, ctx.workspace.id, replacementId) : null
    if (held && (!replacement || !canGive(editor, replacement))) return failure('roleReplacementInvalid')

    const { data: moved, error } = await ctx.supabase.rpc('delete_workspace_role', { p_workspace_id: ctx.workspace.id, p_role_id: role.id, ...(replacement ? { p_replacement_id: replacement.id } : {}) })
    if (error) return { ok: false, error: error.message }
    void recordAudit(ctx.workspace.id, editor.by, { action: 'roleDeleted', target: roleLabelOf(role), ...(replacement ? { after: roleLabelOf(replacement) } : {}) })
    if (replacement && moved?.length) void announceRoleChanges(ctx.supabase, ctx.workspace.id, editor.by, moved, role, replacement)
    return { ok: true }
}

// Each member a deleted role moved reads in the audit log and the webhooks as a change of role.
export async function announceRoleChanges(supabase: Client, workspaceId: number, by: AuditBy, userIds: string[], from: WorkspaceRoleEntry, to: WorkspaceRoleEntry): Promise<void> {
    const identities = await resolveMemberIdentities(supabase, userIds).catch(() => null)
    for (const userId of userIds) {
        const identity = identities?.get(userId)
        void recordAudit(workspaceId, by, { action: 'roleChanged', target: identity?.name ?? identity?.email ?? userId, before: roleLabelOf(from), after: roleLabelOf(to) })
        void emitMemberEvent(workspaceId, 'member.roleChanged', { id: userId, email: identity?.email, name: identity?.name, role: legacyRoleOf(to.kind) })
    }
}

// The role an invitation may carry: one the inviter could give. Null when it may not.
export async function givableRole(ctx: WorkspaceContext, roleId: string): Promise<WorkspaceRoleEntry | null> {
    const [editor, role] = await Promise.all([editorOf(ctx), readRole(ctx.supabase, ctx.workspace.id, roleId)])
    return role && canGive(editor, role) ? role : null
}

// A role named the way the organization API and the back office name one: its id in the workspace, the
// id of the organization's role pushed there, or the legacy `admin` / `member`.
export async function resolveWorkspaceRole(supabase: Client, workspaceId: number, ref: string): Promise<WorkspaceRoleEntry | null> {
    const roles = await listWorkspaceRoles(supabase, workspaceId)
    if (ref === 'admin') return roles.find(role => role.kind === 'admin') ?? null
    if (ref === 'member') return roles.find(role => role.defaultKey === 'member') ?? null
    return roles.find(role => role.id === ref) ?? roles.find(role => role.templateId === ref) ?? null
}

async function adminCount(supabase: Client, workspaceId: number, adminRoleId: string): Promise<number> {
    const { data } = await countWorkspaceMembers(supabase, { workspace_id: workspaceId, role_id: adminRoleId })
    return data ?? 0
}

async function writeMemberRole(supabase: Client, workspaceId: number, userId: string, roleId: string): Promise<string | null> {
    const { error } = await supabase.from('workspace_members').update<MemberUpdate>({ role_id: roleId }).eq('workspace_id', workspaceId).eq('user_id', userId)
    return error?.message ?? null
}

// Gives a member another role. Never one's own, never more than one holds, and the workspace always
// keeps an Admin: two Admins stepping down at once are counted again after the write.
export async function assignMemberRole(ctx: WorkspaceContext, targetUserId: string, roleId: string): Promise<Change> {
    return assignMemberRoleAs(await editorOf(ctx), targetUserId, roleId)
}

export async function assignMemberRoleAs(editor: RoleEditor, targetUserId: string, roleId: string): Promise<Change> {
    if (targetUserId === editor.selfId) return failure('cannotChangeOwnRole')
    const { supabase, workspaceId } = editor
    const [{ data: target }, roles] = await Promise.all([
        selectMaybeSingle(supabase, 'workspace_members', ['role_id'] as const, { user_id: targetUserId, workspace_id: workspaceId, organization_staff: false }),
        listWorkspaceRoles(supabase, workspaceId),
    ])
    if (!target) return failure('userNotMember')
    const next = roles.find(role => role.id === roleId)
    if (!next) return failure('roleNotFound')
    const current = roles.find(role => role.id === target.role_id)
    if (current?.id === next.id) return { ok: true }
    if ((next.kind === 'admin' || current?.kind === 'admin') && !editor.isAdmin) return failure('adminOnlyAdminRole')
    if (!canGive(editor, next)) return failure('missingPermission')

    const admin = roles.find(role => role.kind === 'admin')
    const steppingDown = current?.kind === 'admin' && next.kind !== 'admin'
    if (steppingDown && admin && (await adminCount(supabase, workspaceId, admin.id)) <= 1) return failure('needsAdmin')
    const error = await writeMemberRole(supabase, workspaceId, targetUserId, next.id)
    if (error) return { ok: false, error }
    if (steppingDown && admin && (await adminCount(supabase, workspaceId, admin.id)) === 0) {
        await writeMemberRole(supabase, workspaceId, targetUserId, admin.id)
        return failure('needsAdmin')
    }

    const identity = (await resolveMemberIdentities(supabase, [targetUserId]).catch(() => null))?.get(targetUserId)
    void recordAudit(workspaceId, editor.by, { action: 'roleChanged', target: identity?.name ?? identity?.email ?? targetUserId, before: current ? roleLabelOf(current) : null, after: roleLabelOf(next) })
    void emitMemberEvent(workspaceId, 'member.roleChanged', { id: targetUserId, email: identity?.email, name: identity?.name, role: legacyRoleOf(next.kind) })
    return { ok: true }
}
