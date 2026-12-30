import { vi } from 'vitest'

import { fakeSupabase, writeMethodOf, type FakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { sessionWithMembership } from '@/test/session-membership'
import { DAY_MS } from '@rerun/contracts'

// What every test of the members' actions stands on: the mocked session, emails and engine clean-ups, and a
// Supabase that answers from rows. Imported before the actions, so its mocks apply to them.

const mocks = vi.hoisted(() => ({ revokeMemberComputers: vi.fn(async () => {}), forgetMemberHealthData: vi.fn(async () => {}), getServerSession: vi.fn(), getAuthUser: vi.fn(), sendWorkspaceInviteEmail: vi.fn(), afterTasks: [] as Promise<unknown>[], emailDelivery: true, scope: null as { organizationId: string | null } | null }))

vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: mocks.getServerSession, getSessionWorkspace: mocks.getServerSession, getAuthUser: mocks.getAuthUser }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ revokeMemberComputers: mocks.revokeMemberComputers }))
vi.mock('@/app/api/_services/health-data.service', () => ({ forgetMemberHealthData: mocks.forgetMemberHealthData }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/cloud/email', () => ({ get EMAIL_DELIVERY() { return mocks.emailDelivery }, sendWorkspaceInviteEmail: mocks.sendWorkspaceInviteEmail, BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn(async () => 'https://app.rerun.build/og/board?sig=x') }))
vi.mock('@/lib/brand/host-scope', () => ({ requestHostScope: async () => mocks.scope }))
vi.mock('@/lib/brand/workspace', async importOriginal => ({ ...(await importOriginal<object>()), workspaceAppUrl: async (id: number) => `https://nordlys.rerun.work#${id}` }))
vi.mock('next/server', () => ({ after: (task: () => Promise<unknown>) => void mocks.afterTasks.push(task()) }))

export { mocks }

// The invitation email leaves after the response, so a test reads it once those tasks settled.
export const afterResponse = () => Promise.all(mocks.afterTasks.splice(0))

export type Row = Record<string, unknown>

export const WORKSPACE_ID = 7
export const ME = 'user-me'

// Answers each read, and each write that returns its rows, from in-memory rows filtered on the chain's eq/in/is calls, the way PostgREST would.
export function tableResolver(rows: Record<string, Row[]>) {
    return (table: string, calls: readonly SupabaseCall[]) => {
        if (writeMethodOf(calls) && !calls.some(call => call.method === 'select')) return undefined
        const matching = (rows[table] ?? []).filter(row =>
            calls.every(call => {
                if (call.method === 'eq') return row[call.args[0] as string] === call.args[1]
                if (call.method === 'neq') return row[call.args[0] as string] !== call.args[1]
                if (call.method === 'in') return (call.args[1] as unknown[]).includes(row[call.args[0] as string])
                if (call.method === 'is') return row[call.args[0] as string] == null
                return true
            }),
        )
        const select = calls.find(call => call.method === 'select')
        if ((select?.args[1] as { head?: boolean } | undefined)?.head) return { count: matching.length }
        if (calls.some(call => call.method === 'maybeSingle' || call.method === 'single')) return { data: matching[0] ?? null }
        return { data: matching }
    }
}

export function database(rows: Record<string, Row[]>, emails: Record<string, string> = {}): FakeSupabase {
    const db = fakeSupabase(tableResolver(rows))
    Object.assign(db.client, { auth: { admin: { getUserById: async (id: string) => ({ data: { user: emails[id] ? { email: emails[id] } : null } }) } } })
    withServiceRole(db)
    return db
}

export function signedIn(maxSeats: number | null = 3, email = 'me@acme.test') {
    mocks.getServerSession.mockImplementation(
        sessionWithMembership({
            user: { id: ME, workspace_id: WORKSPACE_ID },
            workspace: { id: WORKSPACE_ID, name: 'Acme', max_seats: maxSeats },
            session: { id: ME, email },
            workspaceRefused: false,
        }),
    )
}

export function member(userId: string, workspaceId = WORKSPACE_ID, role: 'admin' | 'member' = 'admin', boxScope: 'all' | 'assigned' = 'all'): Row {
    return { user_id: userId, workspace_id: workspaceId, role, box_scope: boxScope, organization_staff: false }
}

export const plainMember = (userId: string) => member(userId, WORKSPACE_ID, 'member')

export const linkedIdentity = (email: string, emailVerified = true) => ({ provider: 'google', identity_data: { email, email_verified: emailVerified } })

export function pendingInvite(overrides: Row = {}): Row {
    return { id: 'invite-1', workspace_id: WORKSPACE_ID, email: 'new@acme.test', token: 'tok', status: 'pending', box_scope: 'all', role: 'member', expires_at: new Date(Date.now() + DAY_MS).toISOString(), ...overrides }
}

const roleRow = (id: string, kind: 'admin' | 'default', defaultKey: string | null): Row => ({ id, workspace_id: WORKSPACE_ID, kind, default_key: defaultKey, name: null, permissions: [], template_id: null, created_at: '2026-12-01T00:00:00Z' })
export const ROLES = [roleRow('role-admin', 'admin', null), roleRow('role-member', 'default', 'member')]

export function resetMembers() {
    vi.clearAllMocks()
    mocks.scope = null
    signedIn()
}
