import { createClient, getRequestAccessToken, getRequestWorkspaceId, hasSessionCookie, isPageRequest } from '@/supabase/server'
import type { Database, Enums, Json } from '@/app/api/database.types'
import { requestHostScope } from '@/lib/brand/host-scope'
import { awaitsSecondStep, readAccount, readSettledUser } from '@/lib/auth/two-step/gate'
import { LAST_WORKSPACE_COOKIE, opensOnHost, pickHostWorkspace, readWorkspaceId, type HostMembership, type HostScope } from '@/lib/workspace/host-workspace'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { selectManyWithJoins, selectMaybeSingleWithJoins, selectSingle } from '../supabase-helpers'
import { SESSION_USER_COLUMNS, SESSION_WORKSPACE_COLUMNS } from './session-columns'
import { logIfSlow, serverTiming } from '@/lib/perf/server-timing'
import { memoizedPerRequest } from '@/lib/server/request-memo'
import { ROLE_OF_MEMBERSHIP, permissionsOfMembership } from '@/lib/auth/role-permissions'
import type { PermissionKey } from '@rerun/contracts'

// What the access token says about its bearer, checked against the project's signing key with no
// round-trip to the auth server. It is as fresh as the token: a name or an email changed since it
// was issued shows at the next refresh. What needs the account as the auth server holds it now (its
// identities, an email being changed) reads `getAuthUser`.
export type SessionIdentity = Pick<User, 'id' | 'email' | 'is_anonymous' | 'user_metadata' | 'app_metadata'>

// `credentials`: whether the request carries a token at all, verified here or not.
type SessionBase = { supabase: SupabaseClient<Database>; identity: SessionIdentity | null; credentials: boolean; requestedWorkspaceId: number | null; scope: HostScope | null }

// A bearer client keeps no session, so the token is handed over; a cookie client reads its own.
async function readSessionIdentity(supabase: SupabaseClient<Database>, token: string | null): Promise<SessionIdentity | null> {
    try {
        const { data } = await supabase.auth.getClaims(token ?? undefined)
        const claims = data?.claims
        // Signed in with the first method only: nobody yet, until the second step is done.
        if (!claims?.sub || awaitsSecondStep(claims.app_metadata, claims.aal)) return null
        return { id: claims.sub, email: claims.email, is_anonymous: claims.is_anonymous, user_metadata: claims.user_metadata ?? {}, app_metadata: claims.app_metadata ?? {} }
    } catch {
        return null
    }
}

const openSession = memoizedPerRequest(cache(async (): Promise<SessionBase> => {
    const [supabase, token, requestedWorkspaceId, scope] = await Promise.all([createClient(), getRequestAccessToken(), getRequestWorkspaceId(), requestHostScope()])
    return { supabase, identity: await readSessionIdentity(supabase, token), credentials: token !== null || (await carriesSessionCookie()), requestedWorkspaceId, scope }
}))

// Who is calling, from the token alone: no read of `users` nor of the workspace.
export async function getSessionIdentity(): Promise<SessionIdentity | null> {
    return (await openSession()).identity
}

async function carriesSessionCookie(): Promise<boolean> {
    try {
        return hasSessionCookie(await cookies())
    } catch {
        return false
    }
}

// Filtered on the id even though RLS already keeps one row: the policy's bare `auth.uid()` cannot use
// the primary key, so an empty filter scans every user. A token that cannot be verified here leaves the
// row to RLS alone; a request without any token has no row to read.
async function readStoredUser({ supabase, identity, credentials }: SessionBase) {
    if (!identity && !credentials) return { data: null }
    return selectSingle(supabase, 'users', SESSION_USER_COLUMNS, identity ? { id: identity.id } : {})
}

const MEMBERSHIP_COLUMNS = ['workspace_id', 'role', 'role_id', 'box_scope', 'organization_staff', 'notification_prefs'] as const
const WORKSPACE_OF_MEMBERSHIP = { workspace: { table: 'workspaces', foreignKey: 'workspaces!workspace_members_workspace_id_fkey', columns: SESSION_WORKSPACE_COLUMNS }, ...ROLE_OF_MEMBERSHIP } as const

// The membership and the workspace it opens, in one read: the workspace row only comes back through
// the caller's own membership, under RLS.
async function readMembership(supabase: SupabaseClient<Database>, userId: string, workspaceId: number) {
    if (Number.isNaN(workspaceId)) return null
    const { data } = await selectMaybeSingleWithJoins(supabase, 'workspace_members', MEMBERSHIP_COLUMNS, WORKSPACE_OF_MEMBERSHIP, { user_id: userId, workspace_id: workspaceId })
    return data
}

// The caller's workspaces and whose they are, in one read.
async function readHostMemberships(supabase: SupabaseClient<Database>, userId: string): Promise<HostMembership[]> {
    const { data: rows } = await selectManyWithJoins(supabase, 'workspace_members', ['workspace_id', 'created_at'] as const, { workspace: { table: 'workspaces', foreignKey: 'workspaces!workspace_members_workspace_id_fkey', columns: ['organization_id'] } } as const, { user_id: userId })
    return (rows ?? []).flatMap(row => (row.workspace ? [{ workspaceId: row.workspace_id, organizationId: row.workspace.organization_id ?? null, joinedAt: row.created_at }] : []))
}

async function lastWorkspaceHere(): Promise<number | null> {
    try {
        return readWorkspaceId((await cookies()).get(LAST_WORKSPACE_COOKIE)?.value)
    } catch {
        return null
    }
}

// The workspace a request that names none acts in: the stored one, unless the host it came in on opens
// others. An organization's address opens its own workspaces, whatever asks; a page of Rerun's address
// opens the ones no organization runs, and the calls that come there without a page (a phone, a
// provider coming back) go on as they always have. Null when the host opens none of theirs.
async function unnamedWorkspaceOf({ supabase, scope }: SessionBase, stored: { id: string; workspace_id: number }): Promise<number | null> {
    if (!scope) return stored.workspace_id
    if (scope.organizationId) return pickHostWorkspace(scope, await readHostMemberships(supabase, stored.id), [stored.workspace_id, await lastWorkspaceHere()])
    if (!(await isPageRequest())) return stored.workspace_id
    return pickHostWorkspace(scope, await readHostMemberships(supabase, stored.id), [stored.workspace_id]) ?? stored.workspace_id
}

// A workspace a request names opens on an organization's address only if it is that organization's. It
// is refused rather than replaced: what was meant for one workspace is never done in another.
// Read off the workspace the membership brought back.
function namedOpensHere(scope: HostScope | null, organizationId: string | null): boolean {
    return !scope?.organizationId || opensOnHost(scope, organizationId)
}

// Keyed on the session it reads for, so a render shares one read between everything that asks, and
// a caller holding the session hands it over instead of opening a second one.
type SessionWorkspaceRow = NonNullable<Awaited<ReturnType<typeof readMembership>>>['workspace']

const sessionWorkspaceOf = memoizedPerRequest(cache(async (base: SessionBase) => {
    const { supabase, identity, requestedWorkspaceId } = base
    // A request that names its workspace under a verified token has said everything both reads
    // need, so they leave together. Otherwise the membership waits for the row that names the
    // workspace. Either way both go through RLS, which only answers a JWT PostgREST accepted.
    const named = identity && requestedWorkspaceId !== null ? readMembership(supabase, identity.id, requestedWorkspaceId) : null
    const { data: storedUser } = await readStoredUser(base)

    // The workspace, named by the request or stored on the row, only stands once the caller's own
    // membership proves it: users.workspace_id was once client-writable, and a membership can be
    // revoked after the row was written. Refused, the session carries neither user nor workspace,
    // so every caller fails closed.
    let workspaceRefused = false
    let user = storedUser
    let membership: { role: Enums<'workspace_role'>; roleId?: string | null; permissions?: ReadonlySet<PermissionKey>; box_scope: string; organization_staff: boolean; notification_prefs: Json | null } | null = null
    let workspace: SessionWorkspaceRow | null = null
    if (storedUser) {
        const opened = requestedWorkspaceId ?? (await unnamedWorkspaceOf(base, storedUser))
        const workspaceId = opened ?? storedUser.workspace_id
        const read = opened === null ? null : named && identity?.id === storedUser.id ? await named : await readMembership(supabase, storedUser.id, workspaceId)
        const row = read && (requestedWorkspaceId === null || namedOpensHere(base.scope, read.workspace?.organization_id ?? null)) ? read : null
        membership = row ? { role: row.role, roleId: row.role_id, permissions: permissionsOfMembership(row), box_scope: row.box_scope, organization_staff: row.organization_staff, notification_prefs: row.notification_prefs } : null
        workspace = row?.workspace ?? null
        workspaceRefused = !row
        user = row ? { ...storedUser, workspace_id: workspaceId } : null
    }

    return { supabase, user, workspaceRefused, membership, workspace }
}))

// The caller's user row and the workspace it acts in, nothing more. The guards that only need a
// workspace id stop here instead of paying for the workspace row.
export async function getSessionWorkspace() {
    return sessionWorkspaceOf(await openSession())
}

export const getServerSession = memoizedPerRequest(cache(async () => {
    const timing = serverTiming()
    const base = await timing.measure('open', openSession())
    const { user, workspaceRefused, membership, workspace } = await timing.measure('member', sessionWorkspaceOf(base))
    logIfSlow('session', timing)

    return { user, workspace: user ? workspace : null, workspaceRefused, membership, session: base.identity }
}))

// The account as the auth server holds it now, for what a token cannot say or says too late. Null
// while the second step of its sign-in is still owed.
export async function getAuthUser(): Promise<User | null> {
    const [supabase, token] = await Promise.all([createClient(), getRequestAccessToken()])
    return readSettledUser(supabase, token)
}

// The account even before its second step, for that step alone.
export async function getSigningInAccount(): Promise<{ user: User; pending: boolean } | null> {
    const [supabase, token] = await Promise.all([createClient(), getRequestAccessToken()])
    return readAccount(supabase, token)
}
