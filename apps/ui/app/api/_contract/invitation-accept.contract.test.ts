import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { failure } from '@/lib/i18n/action-error'
import { callRoute, expectContract } from '@/test/mobile-contract'

// An invitation's link opened on the phone: accepted as the web's invitation page accepts it.
const members = vi.hoisted(() => ({ acceptInvitationAction: vi.fn() }))

vi.mock('@/app/api/_actions/members.actions', () => members)
vi.mock('@/lib/auth/two-step/gate', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/auth/two-step/gate')>()),
    readSettledUser: async () => ({ id: 'user-ada', email: 'ada@atelier-nord.fr', is_anonymous: false }),
}))
vi.mock('@/supabase/server', () => ({ createClient: async () => ({}), getRequestAccessToken: async () => 'token' }))
vi.mock('@/app/api/v1/_lib/build-days', () => ({ recordBuildDay: () => {} }))

beforeEach(() => {
    vi.clearAllMocks()
})

describe('accepting an invitation from the phone', () => {
    it('answers the workspace it joined', async () => {
        members.acceptInvitationAction.mockResolvedValue({ ok: true, workspaceId: 42 })
        const { POST } = await import('@/app/api/v1/invitations/[token]/accept/route')

        expect(await expectContract(mobileApi.acceptInvitation, await callRoute(POST, mobileApi.acceptInvitation, { params: { token: 'abc' } }))).toEqual({ workspaceId: 42 })
        expect(members.acceptInvitationAction).toHaveBeenCalledWith('abc')
    })

    it('says why it was refused, with the code the app translates', async () => {
        const { POST } = await import('@/app/api/v1/invitations/[token]/accept/route')
        const refusals = [
            [failure('invitationForEmail', { email: 'emma@maison-lune.fr' }), 403],
            [failure('invitationNotFound'), 404],
            [failure('invitationInvalid'), 409],
            [failure('noSeatLeft'), 409],
            [failure('invitationExpired'), 410],
        ] as const

        for (const [refusal, status] of refusals) {
            members.acceptInvitationAction.mockResolvedValue(refusal)
            expect(await expectContract(mobileApi.acceptInvitation, await callRoute(POST, mobileApi.acceptInvitation, { params: { token: 'abc' } }), status)).toMatchObject({ code: refusal.code })
        }
    })

    it('answers 503 when the hub could not write it', async () => {
        members.acceptInvitationAction.mockResolvedValue({ ok: false, error: 'insert failed' })
        const { POST } = await import('@/app/api/v1/invitations/[token]/accept/route')

        const res = await callRoute(POST, mobileApi.acceptInvitation, { params: { token: 'abc' } })
        expect(res.status).toBe(503)
    })
})
