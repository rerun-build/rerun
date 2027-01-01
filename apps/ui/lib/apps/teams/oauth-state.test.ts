import { beforeAll, describe, expect, it, vi } from 'vitest'
import { openAdminInvite, openSignInState, sealAdminInvite, sealSignInState } from './oauth-state'

const NOW = Date.parse('2026-12-31T10:00:00Z')
const DAY = 86_400_000
const invite = { workspaceId: 7, userId: 'user-1' }

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'teams-state-test-key')
})

describe('the link sent to the Teams admin', () => {
    it('opens for a week', () => {
        const link = sealAdminInvite(invite, NOW)
        expect(openAdminInvite(link, NOW + 6 * DAY)).toEqual(invite)
        expect(openAdminInvite(link, NOW + 8 * DAY)).toBeNull()
    })

    it('opens for nothing it was not sealed as', () => {
        expect(openAdminInvite('forged', NOW)).toBeNull()
        expect(openAdminInvite(null, NOW)).toBeNull()
        expect(openAdminInvite(sealSignInState({ ...invite, nonce: 'n' }, NOW), NOW)).toBeNull()
    })
})

describe('what goes to Microsoft and back', () => {
    it('opens for an hour, with the nonce of the browser that left', () => {
        const state = sealSignInState({ ...invite, nonce: 'n1' }, NOW)
        expect(openSignInState(state, NOW + 60_000)).toEqual({ ...invite, nonce: 'n1' })
        expect(openSignInState(state, NOW + 2 * 3_600_000)).toBeNull()
    })

    it('takes no admin link for a sign-in', () => {
        expect(openSignInState(sealAdminInvite(invite, NOW), NOW)).toBeNull()
        expect(openSignInState(sealSignInState({ ...invite, nonce: '' }, NOW), NOW)).toBeNull()
    })
})
