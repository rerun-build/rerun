import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/app/api/_services/members.service', () => ({ resolveWorkspaceIdentities: vi.fn(async () => new Map()) }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ hasLinkedComputers: vi.fn(), listWorkspaceComputers: vi.fn(), liveRow: vi.fn(), liveRowByHandle: vi.fn(), computerOfToken: vi.fn(), workspaceEngine: vi.fn() }))
vi.mock('@/lib/engine/remote-client', () => ({ syncRemoteAdmin: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const { hasLinkedComputers, listWorkspaceComputers, liveRowByHandle } = await import('@/app/api/_services/remote-computers.service')
const { resolveWorkspaceIdentities } = await import('@/app/api/_services/members.service')
const { computerAdminByHandle, mentionComputerItems } = await import('./remote-computer-items.service')

const ctx = { userId: 'u1', userEmail: 'claire@example.com', authUser: { is_anonymous: false }, workspace: { id: 7 }, role: 'member', supabase: {} } as never

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listWorkspaceComputers).mockResolvedValue({ computers: [], engine: 'ok' })
})

describe('mentionComputerItems', () => {
    it('answers an empty list without asking the box when the workspace has no computer', async () => {
        vi.mocked(hasLinkedComputers).mockResolvedValue(false)
        expect(await mentionComputerItems(ctx)).toEqual({ computers: [], engine: 'none' })
        expect(listWorkspaceComputers).not.toHaveBeenCalled()
    })

    it('reads the box once a computer is linked', async () => {
        vi.mocked(hasLinkedComputers).mockResolvedValue(true)
        expect(await mentionComputerItems(ctx)).toEqual({ computers: [], engine: 'ok' })
        expect(listWorkspaceComputers).toHaveBeenCalledWith(7)
    })
})

// RER-2121: what the card of a command that needs sudo reads.
describe('computerAdminByHandle', () => {
    const row = { id: 'c1', linked_by: 'u2', admin_ready: true, admin_on: false, admin_until: null, admin_change: 0, admin_applied: 0 }

    it('names who linked the computer to a member who did not', async () => {
        vi.mocked(liveRowByHandle).mockResolvedValue(row as never)
        vi.mocked(resolveWorkspaceIdentities).mockResolvedValue(new Map([['u2', { id: 'u2', name: 'Léa' }]]) as never)
        expect(await computerAdminByHandle(ctx, '#studio')).toEqual({ computerId: 'c1', admin: { on: false, until: null, mine: false, ready: true, pending: false, ownerName: 'Léa' } })
        expect(liveRowByHandle).toHaveBeenCalledWith(7, '#studio')
    })

    it('answers none for a computer that cannot be steered from elsewhere', async () => {
        vi.mocked(liveRowByHandle).mockResolvedValue({ ...row, admin_ready: null } as never)
        expect(await computerAdminByHandle(ctx, '#studio')).toEqual({ computerId: 'c1', admin: null })
    })
})
