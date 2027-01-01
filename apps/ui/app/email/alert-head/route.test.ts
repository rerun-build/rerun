import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AlertHead } from '@/lib/og/alert-head'
import { alertHeadStillUrl } from '@/lib/og/alert-head-image'
import { brandIconDataUrl } from '@/lib/og/brand-icon'

const { catalogue, brandOf } = vi.hoisted(() => ({ catalogue: new Map<string, object>(), brandOf: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: async (_client: unknown, _table: string, _columns: unknown, { slug }: { slug: string }) => ({ data: catalogue.get(slug) ?? null }) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: brandOf }))
vi.mock('@/lib/og/brand-icon', async original => ({ brandIconDataUrl: vi.fn((await original<typeof import('@/lib/og/brand-icon')>()).brandIconDataUrl) }))

const AGENCY: Brand = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', iconUrl: 'https://cdn.test/nordlys.svg', appUrl: 'https://agents.nordlys.no' }
const SQUARE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0000ff"/></svg>'
const LINKEDIN: AlertHead = { subject: { app: 'linkedin-pro' }, state: 'notice' }
const CLAUDE: AlertHead = { subject: { provider: 'claude' }, state: 'signedOut' }

// The drawing loads its own engine through fetch: only the logos are answered here.
function logos(answer: () => Response) {
    const real = fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (String(input).startsWith('https://cdn.test/') ? answer() : real(input, init)))
}

// Loaded anew for each test: the route keeps what it drew.
let GET: typeof import('./route').GET

const logoReads = () => vi.mocked(fetch).mock.calls.filter(([input]) => String(input).startsWith('https://cdn.test/')).length

async function draw(head: AlertHead, frame: { dir: 'ltr' | 'rtl'; workspaceId?: number } = { dir: 'ltr' }) {
    const res = await GET(new Request(alertHeadStillUrl(head, frame, 'https://app.test')))
    const png = Buffer.from(await res.arrayBuffer())
    return { res, png, cache: res.headers.get('Cache-Control') }
}

// The colour at a point of the 520 × 180 frame.
async function colorAt(png: Buffer, x: number, y: number) {
    const { data } = await sharp(png).removeAlpha().extract({ left: x * 2, top: y * 2, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true })
    return [...data]
}

const isBlue = ([red, green, blue]: number[]) => blue > 200 && red < 60 && green < 60
const LEFT_TILE = [186, 90] as const
const RIGHT_TILE = [334, 90] as const

beforeEach(async () => {
    vi.resetModules()
    ;({ GET } = await import('./route'))
    vi.stubEnv('BOARD_IMAGE_SECRET', 'test-secret')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(brandIconDataUrl).mockClear()
    brandOf.mockResolvedValue(AGENCY)
    catalogue.clear()
    catalogue.set('linkedin-pro', { name: 'LinkedIn Pro', icon: 'https://cdn.test/linkedin.svg', category: 'marketing' })
    logos(() => new Response(SQUARE))
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
})

describe('GET /email/alert-head', () => {
    it('refuses an address the server did not sign', async () => {
        const url = new URL(alertHeadStillUrl(LINKEDIN, { dir: 'ltr' }, 'https://app.test'))
        url.searchParams.set('app', 'hubspot')
        expect((await GET(new Request(url))).status).toBe(403)
    })

    it.each([
        ['app', LINKEDIN],
        ['account', CLAUDE],
        ['state', { subject: null, state: 'failed' } as AlertHead],
    ])('draws the head of an alert about an %s at the size of the capture, kept for good', async (_about, head) => {
        const { res, png, cache } = await draw(head)
        expect([res.status, res.headers.get('Content-Type')]).toEqual([200, 'image/png'])
        expect(await sharp(png).metadata()).toMatchObject({ width: 1040, height: 360 })
        expect(cache).toContain('immutable')
    })

    it('puts the app on the side the language reads from', async () => {
        const ltr = await draw(LINKEDIN)
        const rtl = await draw(LINKEDIN, { dir: 'rtl' })
        expect([isBlue(await colorAt(ltr.png, ...LEFT_TILE)), isBlue(await colorAt(ltr.png, ...RIGHT_TILE))]).toEqual([true, false])
        expect(isBlue(await colorAt(rtl.png, ...RIGHT_TILE))).toBe(true)
    })

    it('wears the icon of the organization in a white label workspace, never Rerun’s', async () => {
        const { png } = await draw(CLAUDE, { dir: 'ltr', workspaceId: 7 })
        expect(isBlue(await colorAt(png, ...RIGHT_TILE))).toBe(true)

        brandOf.mockResolvedValue({ ...AGENCY, iconUrl: null })
        expect((await draw(CLAUDE, { dir: 'ltr', workspaceId: 7 })).res.status).toBe(200)
        expect(brandIconDataUrl).not.toHaveBeenCalled()
    })

    it('draws nothing rather than Rerun’s icon when the organization cannot be read', async () => {
        brandOf.mockRejectedValue(new Error('down'))
        const { res, cache } = await draw(CLAUDE, { dir: 'ltr', workspaceId: 7 })
        expect([res.status, cache]).toEqual([503, 'no-store'])
    })

    it('darkens a white logo on its white tile', async () => {
        catalogue.set('linkedin-pro', { name: 'LinkedIn Pro', icon: 'https://cdn.test/linkedin.svg?tone=light', category: 'marketing' })
        const { png } = await draw(LINKEDIN)
        expect(Math.max(...(await colorAt(png, ...LEFT_TILE)))).toBeLessThan(40)
    })

    it('shows the app’s initial when its logo cannot be read, and asks for it again soon', async () => {
        vi.mocked(fetch).mockRestore()
        logos(() => new Response('gone', { status: 404 }))
        const { res, cache } = await draw(LINKEDIN)
        expect([res.status, cache]).toEqual([200, 'public, max-age=300'])
    })

    it('draws a complete head once for everyone who asks for it', async () => {
        const [first, second] = await Promise.all([draw(LINKEDIN), draw(LINKEDIN)])
        const later = await draw(LINKEDIN)
        expect(logoReads()).toBe(1)
        expect(second.png.equals(first.png) && later.png.equals(first.png)).toBe(true)
        expect(later.cache).toContain('immutable')
    })

    it('draws a head again once the logo it missed can be read', async () => {
        let answer = () => new Response('gone', { status: 404 })
        vi.mocked(fetch).mockRestore()
        logos(() => answer())
        expect((await draw(LINKEDIN)).cache).toBe('public, max-age=300')

        answer = () => new Response(SQUARE)
        const { png, cache } = await draw(LINKEDIN)
        expect(cache).toContain('immutable')
        expect(isBlue(await colorAt(png, ...LEFT_TILE))).toBe(true)
    })

    it('reads a logo the app serves itself from its own files', async () => {
        catalogue.set('linkedin-pro', { name: 'LinkedIn Pro', icon: '/services/linkedin.svg?tone=dark', category: 'marketing' })
        expect((await draw(LINKEDIN)).cache).toContain('immutable')
        expect(vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes('linkedin.svg'))).toEqual([])
    })

    it('shows the state alone for an app the catalogue does not know', async () => {
        catalogue.clear()
        const { res, cache } = await draw(LINKEDIN)
        expect([res.status, cache]).toEqual([200, 'public, max-age=300'])
    })
})
