import type { User } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ selectMany: vi.fn(), requestHostScope: vi.fn() }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: mocks.selectMany }))
vi.mock('@/lib/brand/host-scope', () => ({ requestHostScope: mocks.requestHostScope }))

const { invitationAwaitingSignIn } = await import('./pending-invite.server')

const NOW = new Date('2026-12-22T12:00:00.000Z')
const ada = { id: 'user-ada', email: 'Ada@Example.com', identities: [] } as unknown as User

function answer(invites: { token: string; workspace_id: number }[], workspaces: { id: number; organization_id: string | null }[] = []) {
    mocks.selectMany.mockImplementation(async (_client: unknown, table: string) => ({ data: table === 'workspace_invitations' ? invites : workspaces, error: null }))
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    mocks.selectMany.mockReset()
    mocks.requestHostScope.mockReset().mockResolvedValue(null)
})

describe('invitationAwaitingSignIn', () => {
    it('asks for a pending, unexpired invitation of the account, sent to sign in less than 30 minutes ago, and opens it in the browser', async () => {
        answer([{ token: 'tok en', workspace_id: 7 }])

        await expect(invitationAwaitingSignIn(ada)).resolves.toBe('/invite/tok%20en?web=1')
        expect(mocks.selectMany).toHaveBeenCalledWith(
            expect.anything(),
            'workspace_invitations',
            ['token', 'workspace_id'],
            { email: ['ada@example.com'], status: 'pending', expires_at: { gt: NOW.toISOString() }, sign_in_asked_at: { gte: '2026-12-22T11:30:00.000Z' } },
            { column: 'sign_in_asked_at', ascending: false }
        )
    })

    it('finds nothing when no invitation waits', async () => {
        answer([])

        await expect(invitationAwaitingSignIn(ada)).resolves.toBeUndefined()
    })

    it('keeps to the invitations this address opens', async () => {
        mocks.requestHostScope.mockResolvedValue({ organizationId: null })
        answer(
            [
                { token: 'org-invite', workspace_id: 1 },
                { token: 'rerun-invite', workspace_id: 2 },
            ],
            [
                { id: 1, organization_id: 'org-1' },
                { id: 2, organization_id: null },
            ]
        )

        await expect(invitationAwaitingSignIn(ada)).resolves.toBe('/invite/rerun-invite?web=1')
    })

    it('finds nothing when every invitation belongs to another address', async () => {
        mocks.requestHostScope.mockResolvedValue({ organizationId: 'org-2' })
        answer([{ token: 'org-invite', workspace_id: 1 }], [{ id: 1, organization_id: 'org-1' }])

        await expect(invitationAwaitingSignIn(ada)).resolves.toBeUndefined()
    })
})
