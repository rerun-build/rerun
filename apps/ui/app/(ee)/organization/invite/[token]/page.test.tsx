import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ enabled: true, load: vi.fn(), accept: vi.fn() }))
vi.mock('@rerun/cloud/organizations', () => ({ get ORGANIZATIONS_ENABLED() { return mocks.enabled } }))
vi.mock('@/ee/actions/organization-team.actions', () => ({ loadOrganizationInvitationAction: mocks.load, acceptOrganizationInvitationAction: mocks.accept }))
vi.mock('@/ee/components/organization/join/JoinCard', () => ({ JoinCard: () => null }))
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('NOT FOUND')
    },
    redirect: (to: string) => {
        throw new Error(`REDIRECT ${to}`)
    },
}))
const { default: TeamInvitePage } = await import('./page')

const open = () => TeamInvitePage({ params: Promise.resolve({ token: 'tok' }) })

beforeEach(() => {
    mocks.enabled = true
    mocks.load.mockReset().mockResolvedValue({ status: 'notFound' })
    mocks.accept.mockReset()
})

describe('an invitation to the team of an organization', () => {
    it('accepts nothing by being opened, whoever opens it', async () => {
        for (const status of ['ready', 'signedOut', 'otherAccount', 'used', 'expired', 'suspended', 'notFound']) {
            mocks.load.mockResolvedValue({ status })
            await open()
        }
        expect(mocks.load).toHaveBeenCalledWith('tok')
        expect(mocks.accept).not.toHaveBeenCalled()
    })

    it('leads whoever it already let in to the console', async () => {
        mocks.load.mockResolvedValue({ status: 'joined' })
        await expect(open()).rejects.toThrow('REDIRECT /organization')
    })

    it('does not exist on an install without organizations', async () => {
        mocks.enabled = false
        await expect(open()).rejects.toThrow('NOT FOUND')
        expect(mocks.load).not.toHaveBeenCalled()
    })
})
