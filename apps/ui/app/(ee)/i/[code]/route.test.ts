import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { codeOwner, referrerOfCode } from '@/ee/services/referral-attach.service'
import { referralCardSignature } from '@/lib/account/year-card'

import { GET } from './route'

vi.mock('@rerun/cloud/billing', () => ({ BILLING_ENABLED: true }))
vi.mock('@/ee/services/referral-attach.service', () => ({ codeOwner: vi.fn(), referrerOfCode: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun' })), workspaceAppUrl: vi.fn(async () => 'https://app.rerun.build') }))
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (key: string, values?: Record<string, string>) => `${key}:${JSON.stringify(values ?? {})}`) }))

const OWNER = { code: 'clement', workspace_id: 7, user_id: 'u1' }

function visit(code: string, headers?: Record<string, string>, search = '') {
    return GET(new NextRequest(`https://app.rerun.build/i/${code}${search}`, { headers }), { params: Promise.resolve({ code }) })
}

const PREVIEW = { 'user-agent': 'Twitterbot/1.0' }

beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('BOARD_IMAGE_SECRET', 'test-secret')
})

describe('GET /i/[code]', () => {
    it('keeps a known code in a cookie and sends the visitor to the sign-in', async () => {
        vi.mocked(codeOwner).mockResolvedValue(OWNER)

        const response = await visit('Clement')

        expect(codeOwner).toHaveBeenCalledWith('clement')
        expect(response.headers.get('location')).toBe('https://app.rerun.build/auth')
        const cookie = response.headers.get('set-cookie') ?? ''
        expect(cookie).toContain('rerun_referral=clement')
        expect(cookie.toLowerCase()).toContain('httponly')
    })

    it('sends the visitor to the public origin behind the proxy, with a secure cookie', async () => {
        vi.mocked(codeOwner).mockResolvedValue(OWNER)
        const request = new NextRequest('http://0.0.0.0:3000/i/clement', { headers: { 'x-forwarded-host': 'app.rerun.build', 'x-forwarded-proto': 'https' } })

        const response = await GET(request, { params: Promise.resolve({ code: 'clement' }) })

        expect(response.headers.get('location')).toBe('https://app.rerun.build/auth')
        expect((response.headers.get('set-cookie') ?? '').toLowerCase()).toContain('secure')
    })

    it('treats an unknown code as a plain visit, without a cookie', async () => {
        vi.mocked(codeOwner).mockResolvedValue(null)

        const response = await visit('nobody')

        expect(response.headers.get('location')).toBe('https://app.rerun.build/')
        expect(response.headers.get('set-cookie')).toBeNull()
    })

    it('answers a link the card shared with a preview whose picture is the card', async () => {
        vi.mocked(codeOwner).mockResolvedValue(OWNER)
        vi.mocked(referrerOfCode).mockResolvedValue({ firstName: 'Clément' })
        const card = referralCardSignature('clement')

        const response = await visit('clement', PREVIEW, `?c=${card}`)

        expect(response.status).toBe(200)
        expect(response.headers.get('cache-control')).toBe('private, max-age=3600')
        const html = await response.text()
        expect(html).toContain(`<meta property="og:image" content="https://app.rerun.build/og/referral/clement?c=${card}">`)
        expect(html).toContain('titleNamed:')
    })

    it('leaves the card out of the preview of a link it did not share', async () => {
        vi.mocked(codeOwner).mockResolvedValue(OWNER)
        vi.mocked(referrerOfCode).mockResolvedValue({ firstName: 'Clément' })

        for (const search of ['', '?c=0123456789abcdef']) {
            const html = await (await visit('clement', PREVIEW, search)).text()
            expect(html).toContain('<meta property="og:image" content="https://app.rerun.build/og/referral/clement">')
        }
    })

    it('keeps the code on the preview too, and links on to the sign-in', async () => {
        vi.mocked(codeOwner).mockResolvedValue(OWNER)
        vi.mocked(referrerOfCode).mockResolvedValue(null)

        const response = await visit('clement', PREVIEW)

        expect(response.headers.get('set-cookie') ?? '').toContain('rerun_referral=clement')
        expect(await response.text()).toContain('<body><a href="https://app.rerun.build/auth">title:')
    })
})
