import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { failure } from '@/lib/i18n/action-error'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase } from '@/test/supabase-fake'

// The phone's team question: one address invited at a time, as the web's team step does.
const members = vi.hoisted(() => ({ inviteToWorkspaceAction: vi.fn() }))
const state = vi.hoisted(() => ({ ctx: null as WorkspaceContext | null }))

vi.mock('@/app/api/_actions/members.actions', () => members)
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal, { admin: true }))

beforeEach(() => {
    vi.clearAllMocks()
    state.ctx = contractContext(fakeSupabase(), { role: 'admin' })
})

describe('inviting the team from the phone', () => {
    it('invites an address, with its link where no email leaves', async () => {
        members.inviteToWorkspaceAction.mockResolvedValue({ ok: true, inviteUrl: 'https://app.rerun.build/invite/abc' })
        const { POST } = await import('@/app/api/v1/members/invites/route')

        expect(await expectContract(mobileApi.inviteMember, await callRoute(POST, mobileApi.inviteMember, { body: { email: 'emma@maison-lune.fr' } }))).toEqual({ inviteUrl: 'https://app.rerun.build/invite/abc' })
        expect(members.inviteToWorkspaceAction).toHaveBeenCalledWith('emma@maison-lune.fr')
    })

    it('answers no link when the invitation went by email', async () => {
        members.inviteToWorkspaceAction.mockResolvedValue({ ok: true })
        const { POST } = await import('@/app/api/v1/members/invites/route')

        expect(await expectContract(mobileApi.inviteMember, await callRoute(POST, mobileApi.inviteMember, { body: { email: 'hugo@maison-lune.fr' } }))).toEqual({ inviteUrl: null })
    })

    it('answers 409 for someone already in the workspace, and 400 for what is not an address', async () => {
        const { POST } = await import('@/app/api/v1/members/invites/route')

        members.inviteToWorkspaceAction.mockResolvedValue(failure('alreadyMember'))
        expect(await expectContract(mobileApi.inviteMember, await callRoute(POST, mobileApi.inviteMember, { body: { email: 'ada@atelier-nord.fr' } }), 409)).toMatchObject({ code: 'alreadyMember' })

        members.inviteToWorkspaceAction.mockResolvedValue(failure('invalidEmailShort'))
        await expectContract(mobileApi.inviteMember, await callRoute(POST, mobileApi.inviteMember, { body: { email: 'ada' } }), 400)
    })
})
