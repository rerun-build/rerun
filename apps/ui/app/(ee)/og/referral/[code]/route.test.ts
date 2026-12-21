import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readYearCard } from '@/app/api/_services/account-year.service'
import { codeOwner } from '@/ee/services/referral-attach.service'
import { referralCardSignature } from '@/lib/account/year-card'
import { captureOgCard, ogFallbackResponse } from '@/lib/og/capture'

import { GET } from './route'

vi.mock('@rerun/cloud/billing', () => ({ BILLING_ENABLED: true }))
vi.mock('@/ee/services/referral-attach.service', () => ({ codeOwner: vi.fn() }))
vi.mock('@/app/api/_services/account-year.service', () => ({ readYearCard: vi.fn() }))
vi.mock('@/lib/og/capture', () => ({
    OG_VERSION: 'v1',
    readOgRequest: vi.fn(() => ({ format: 'og', fresh: false })),
    captureOgCard: vi.fn(async () => new Response('card')),
    ogFallbackResponse: vi.fn(() => new Response('app')),
}))

const OWNER = { code: 'clement', workspace_id: 7, user_id: 'u1' }

function picture(code: string, search = '') {
    return GET(new Request(`https://app.rerun.build/og/referral/${code}${search}`), { params: Promise.resolve({ code }) })
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('BOARD_IMAGE_SECRET', 'test-secret')
    vi.mocked(codeOwner).mockResolvedValue(OWNER)
    vi.mocked(readYearCard).mockResolvedValue({ person: { name: 'Clément', avatarUrl: null }, year: {} as never, label: 2026, host: 'app.rerun.build' })
})

describe('GET /og/referral/[code]', () => {
    it('draws the card of the year for a link the card shared', async () => {
        const response = await picture('Clement', `?c=${referralCardSignature('clement')}`)

        expect(await response.text()).toBe('card')
        expect(readYearCard).toHaveBeenCalledWith({ workspaceId: 7, userId: 'u1' })
        expect(captureOgCard).toHaveBeenCalledWith(expect.objectContaining({ cacheKey: 'referral:clement:og:v1' }))
    })

    it('gives a guessed code the app card, without reading the member', async () => {
        for (const search of ['', '?c=0123456789abcdef', `?c=${referralCardSignature('someone')}`]) {
            expect(await (await picture('clement', search)).text()).toBe('app')
        }
        expect(codeOwner).not.toHaveBeenCalled()
        expect(readYearCard).not.toHaveBeenCalled()
        expect(captureOgCard).not.toHaveBeenCalled()
        expect(ogFallbackResponse).toHaveBeenCalledTimes(3)
    })

    it('gives the app card while the year has no run to show', async () => {
        vi.mocked(readYearCard).mockResolvedValue(null)

        expect(await (await picture('clement', `?c=${referralCardSignature('clement')}`)).text()).toBe('app')
        expect(captureOgCard).not.toHaveBeenCalled()
    })
})
