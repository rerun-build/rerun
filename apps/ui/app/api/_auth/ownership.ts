import { toBoxScope, type BoxScope } from '@/app/api/_auth/box-scope'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { realEmail } from '@/lib/auth/placeholder-email'
import type { Database, Enums } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getServerSession, getSessionWorkspace, type SessionIdentity } from '@/supabase/session/getServerSession'
import { selectSingle } from '@/supabase/supabase-helpers'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ErrorCode } from '@/lib/i18n/action-error'
import type { PermissionKey } from '@rerun/contracts'
import { legacyPermissions } from '@/lib/auth/role-permissions'

// Why this module exists: every mutation/read in the API goes through the
// service-role client (createServiceRoleClient), which BYPASSES Row Level
// Security. RLS therefore protects direct browser/PostgREST access but not this
// path. These helpers re-establish object-level authorization in code: they
// resolve the caller's workspace from the auth session (never trusting an id
// passed by the client) and assert the target resource belongs to it.

export { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'

const NOT_A_MEMBER = 'notMember' satisfies ErrorCode

export type WorkspaceRole = Enums<'workspace_role'>

export { toBoxScope, type BoxScope } from '@/app/api/_auth/box-scope'

// The signed-in user's workspace, read through the RLS-respecting session client
// (getSessionWorkspace), so it can't be spoofed by the request body. Throws when
// there is no authenticated user.
export async function requireWorkspaceId(): Promise<number> {
    const { user, workspaceRefused } = await getSessionWorkspace()
    if (workspaceRefused) throw new AuthorizationError(NOT_A_MEMBER)
    if (!user?.workspace_id) throw new UnauthenticatedError()
    return user.workspace_id
}

export type WorkspaceContext = {
    userId: string
    userEmail: string | null
    // The language the account chose, null while it follows the browser.
    userLocale: string | null
    authUser: SessionIdentity
    workspace: NonNullable<Awaited<ReturnType<typeof getServerSession>>['workspace']>
    role: WorkspaceRole
    // The caller's role and what it grants, before the organization's switches. A context built without
    // them (a fixture) holds what its legacy role did: read them through contextPermissions.
    roleId?: string | null
    permissions?: ReadonlySet<PermissionKey>
    boxScope: BoxScope
    // Here for the organization that runs the workspace: what they do is signed by its brand.
    organizationStaff?: boolean
    supabase: SupabaseClient<Database>
}

// The same resolution as requireWorkspaceId, one step further: it also hands back the workspace row,
// the caller's role and the service-role client the caller is about to need. The membership is the
// one the session read under RLS to accept the workspace, so a revoked one never gets this far.
export async function requireWorkspaceContext(): Promise<WorkspaceContext> {
    const { user, workspace, session, membership, workspaceRefused } = await getServerSession()
    if (workspaceRefused) throw new AuthorizationError(NOT_A_MEMBER)
    if (!user?.id || !user.workspace_id || !workspace || !session) throw new UnauthenticatedError()
    if (!membership) throw new AuthorizationError(NOT_A_MEMBER)

    return { userId: user.id, userEmail: realEmail(session.email), userLocale: user.locale, authUser: session, workspace, role: membership.role, roleId: membership.roleId, permissions: membership.permissions, boxScope: toBoxScope(membership.box_scope), organizationStaff: membership.organization_staff, supabase: createServiceRoleClient() }
}

export function contextPermissions(ctx: Pick<WorkspaceContext, 'role' | 'permissions'>): ReadonlySet<PermissionKey> {
    return ctx.permissions ?? legacyPermissions(ctx.role)
}

export const ADMIN_ONLY = 'adminOnly' satisfies ErrorCode

export async function requireAdminContext(code: ErrorCode = ADMIN_ONLY): Promise<WorkspaceContext> {
    const ctx = await requireWorkspaceContext()
    if (ctx.role !== 'admin') throw new AuthorizationError(code)
    return ctx
}

type OwnedSpace = { workspace_id: number }

// The workspace comes in explicitly for the callers that proved their identity with an API key
// rather than a browser session; the session variant below is the same check, one line thinner.
export async function assertSpaceOwnedBy(workspaceId: number, spaceId: string): Promise<OwnedSpace> {
    const supabase = createServiceRoleClient()
    const { data: space } = await selectSingle(supabase, 'spaces', ['workspace_id'] as const, { id: spaceId })
    if (!space || space.workspace_id !== workspaceId) throw new AuthorizationError('spaceNotFound')
    return space
}

export async function assertSpaceInWorkspace(spaceId: string): Promise<OwnedSpace> {
    return assertSpaceOwnedBy(await requireWorkspaceId(), spaceId)
}

// Some things need one person to stand for the workspace: the account an API key acts as, the
// recipient of billing mail. That is the earliest admin, the account everything already hangs off,
// or the earliest member should no admin be left. Answers null so each caller writes its own refusal.
export async function workspaceFounderUserId(workspaceId: number): Promise<string | null> {
    const supabase = createServiceRoleClient()
    const { data: members } = await selectWorkspaceMembers(supabase, ['user_id', 'role'] as const, { workspace_id: workspaceId })
    return earliestAdminFirst(members ?? [])?.user_id ?? null
}

export function earliestAdminFirst<T extends { role: WorkspaceRole }>(membersByAge: T[]): T | undefined {
    return membersByAge.find(m => m.role === 'admin') ?? membersByAge[0]
}
