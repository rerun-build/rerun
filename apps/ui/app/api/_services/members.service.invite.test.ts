import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'

// The trial day of "Invite a teammate" was only added when a board next loaded: an invitation sent
// by the Chief of Staff or from a phone ticked the step and left the day behind.

const mocks = vi.hoisted(() => ({ markTeammateInvited: vi.fn() }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: false, sendWorkspaceInviteEmail: vi.fn(), BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/getting-started.service', () => ({ markTeammateInvited: mocks.markTeammateInvited }))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: async () => (await import('@rerun/contracts')).RERUN_BRAND }))

const { inviteMember } = await import('./members.service')

const WORKSPACE = 7
let pending: { id: string; token: string; box_scope: string; role: string } | null
let db: FakeSupabase

const invite = (email: string) => inviteMember({ supabase: db.client, workspace: { id: WORKSPACE, name: 'Acme', max_seats: null }, invitedBy: { userId: 'owner', email: null } }, email)

beforeEach(() => {
    vi.clearAllMocks()
    pending = null
    db = fakeSupabase((table, calls) => {
        if (table === 'workspace_members') return { data: [] }
        if (table !== 'workspace_invitations') return undefined
        if (writeMethodOf(calls) === 'insert') {
            pending = { id: 'invitation-1', token: 'token-1', box_scope: 'all', role: 'member' }
            return { data: null, error: null }
        }
        return writeMethodOf(calls) ? { data: null, error: null } : { data: pending, count: pending ? 1 : 0 }
    })
})

describe('inviting a teammate', () => {
    it('tells the getting-started list, so the trial day comes with the invitation', async () => {
        await expect(invite('new@acme.io')).resolves.toMatchObject({ ok: true })
        expect(mocks.markTeammateInvited).toHaveBeenCalledExactlyOnceWith(WORKSPACE)
    })

    it('says nothing for an address refused, nor for an invitation already pending', async () => {
        await invite('not an address')
        expect(mocks.markTeammateInvited).not.toHaveBeenCalled()

        await invite('new@acme.io')
        await invite('new@acme.io')
        expect(mocks.markTeammateInvited).toHaveBeenCalledTimes(1)
    })
})
