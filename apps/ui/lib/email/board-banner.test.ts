import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'
import { FOREMAN_AGENT_ID, RERUN_BRAND } from '@rerun/contracts'
import { readAlertHeadRequest } from '@/lib/og/alert-head-image'
import { alertBanner, alertHeadBanner, alertHeadBannerByLocale, emailBoardBanner, emailPortrait } from './board-banner'

function database() {
    return fakeSupabase(table => (table === 'agents' ? { data: [{ id: 'a', name: 'Scout' }] } : undefined))
}

function respond(init: ResponseInit) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('png', init))
}

describe('emailBoardBanner', () => {
    beforeEach(() => {
        vi.stubEnv('BOARD_IMAGE_SECRET', 'test-secret')
        vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllEnvs()
    })

    it('links the board once it is captured, at the frame of an email scene', async () => {
        const fetch = respond({ status: 200 })

        const url = await emailBoardBanner(database().client, 7, 'working', 1_000)

        expect(url).toMatch(/\/og\/board\?/)
        const params = new URL(url as string).searchParams
        expect([params.get('w'), params.get('h')]).toEqual(['520', '240'])
        expect(fetch).toHaveBeenCalledWith(url, expect.anything())
    })

    it('falls back on the usual banner when the capture service served its brand image', async () => {
        respond({ status: 200, headers: { 'X-Og-Fallback': '1' } })

        await expect(emailBoardBanner(database().client, 7, 'working', 1_000)).resolves.toBeUndefined()
    })

    it('falls back on the usual banner when the capture does not come back', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'))

        await expect(emailBoardBanner(database().client, 7, 'working', 1_000)).resolves.toBeUndefined()
    })

    it('never throws when the board cannot be signed', async () => {
        vi.stubEnv('BOARD_IMAGE_SECRET', '')
        const fetch = respond({ status: 200 })

        await expect(emailBoardBanner(database().client, 7, 'working', 1_000)).resolves.toBeUndefined()
        expect(fetch).not.toHaveBeenCalled()
    })
})

describe('a white label workspace', () => {
    afterEach(() => vi.restoreAllMocks())

    it('gets no board of buddies on top of its emails', async () => {
        const fetch = respond({ status: 200 })
        const agency = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys' }
        await expect(emailBoardBanner(database().client, 7, 'working', 1_000, agency)).resolves.toBeUndefined()
        await expect(alertBanner({ kind: 'cause', cause: 'credits', coworkers: [{ name: 'Kai', look: { eyes: 'round', mouth: 'smile', color: '#0f52ff' } }] }, 1_000, agency)).resolves.toBeUndefined()
        expect(fetch).not.toHaveBeenCalled()
    })
})

describe('emailPortrait', () => {
    afterEach(() => vi.restoreAllMocks())

    const COWORKER = { agentId: 'agent-1', name: 'Kai Moreau', look: null }
    const AGENCY = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', color: '#0e9f8e', chiefOfStaffImageUrl: 'https://cdn.test/chief.webp', appUrl: 'https://agents.nordlys.no' }

    it('links the portrait turned towards its bubble, on the side the language reads from', async () => {
        respond({ status: 200 })
        expect(new URL((await emailPortrait(COWORKER, 'en', 1_000)) as string).searchParams.get('bare')).toBe('right')
        expect(new URL((await emailPortrait(COWORKER, 'ar', 1_000)) as string).searchParams.get('bare')).toBe('left')
    })

    it('is served by the app of the brand the email wears, never by Rerun’s under an organization', async () => {
        respond({ status: 200 })
        const brand = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', appUrl: 'https://agents.nordlys.no' }
        expect(new URL((await emailPortrait(COWORKER, 'en', 1_000, brand)) as string).origin).toBe('https://agents.nordlys.no')
    })

    it('is a white label coworker’s picture as a PNG disc of the brand’s app, never its buddy', async () => {
        respond({ status: 200 })
        const look = { eyes: 'round', mouth: 'smile', color: '#0f52ff', image: { id: 'base-contrast-teal', url: '/coworker-images/contrast/teal.webp' } } as const
        await expect(emailPortrait({ ...COWORKER, look }, 'en', 1_000, AGENCY)).resolves.toBe('https://agents.nordlys.no/email/coworker?src=%2Fcoworker-images%2Fcontrast%2Fteal.webp&v=1')
    })

    it('is the initials of a white label coworker without a picture, on the organization’s colour', async () => {
        respond({ status: 200 })
        const url = new URL((await emailPortrait(COWORKER, 'en', 1_000, AGENCY)) as string)
        expect(url.pathname).toBe('/og/coworker/initials-KM-0e9f8e')
        expect(url.searchParams.get('bare')).toBe('right')
    })

    it('is the agency’s picture for its Chief of Staff', async () => {
        respond({ status: 200 })
        await expect(emailPortrait({ agentId: FOREMAN_AGENT_ID, name: 'Chief of Staff', look: null }, 'en', 1_000, AGENCY)).resolves.toBe('https://agents.nordlys.no/email/coworker?src=https%3A%2F%2Fcdn.test%2Fchief.webp&v=1')
    })

    it('does without it when the capture fails', async () => {
        respond({ status: 502 })
        await expect(emailPortrait(COWORKER, 'en', 1_000)).resolves.toBeUndefined()
    })
})

describe('alertHeadBanner', () => {
    beforeEach(() => {
        vi.stubEnv('BOARD_IMAGE_SECRET', 'test-secret')
        vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllEnvs()
    })

    const CHATGPT = { subject: { provider: 'codex' }, state: 'signedOut' } as const
    const AGENCY = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', appUrl: 'https://agents.nordlys.no' }

    it('is one address for every Rerun recipient, read from the side their language reads from', async () => {
        const fetch = respond({ status: 200 })

        const url = new URL((await alertHeadBanner(CHATGPT, { brand: RERUN_BRAND, workspaceId: 7, locale: 'ar' }, 1_000)) as string)

        expect(url.pathname).toBe('/og/alert-head')
        expect([url.searchParams.get('provider'), url.searchParams.get('dir'), url.searchParams.has('ws')]).toEqual(['codex', 'rtl', false])
        expect(fetch).toHaveBeenCalledWith(url.toString(), expect.anything())
    })

    it('names a white label workspace, so its head wears the organization’s icon, from its own address', async () => {
        respond({ status: 200 })

        const url = new URL((await alertHeadBanner(CHATGPT, { brand: AGENCY, workspaceId: 7, locale: 'en' }, 1_000)) as string)

        expect([url.origin, url.searchParams.get('ws'), url.searchParams.get('dir')]).toEqual(['https://agents.nordlys.no', '7', 'ltr'])
    })

    it('captures one head per reading direction for every recipient of an alert, the left-to-right one before the first', async () => {
        const fetch = respond({ status: 200 })

        const headFor = alertHeadBannerByLocale(CHATGPT, { brand: RERUN_BRAND, workspaceId: 7 }, 1_000)
        expect(fetch).toHaveBeenCalledTimes(1)

        const [en, fr, de] = await Promise.all([headFor('en'), headFor('fr'), headFor('de')])
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(new Set([en, fr, de]).size).toBe(1)

        const [ar, he] = await Promise.all([headFor('ar'), headFor('he')])
        expect(fetch).toHaveBeenCalledTimes(2)
        expect(ar).toBe(he)
        expect(new URL(ar as string).searchParams.get('dir')).toBe('rtl')
    })

    it.each([
        ['served its brand image', { status: 200, headers: { 'X-Og-Fallback': '1' } }],
        ['failed', { status: 502 }],
    ])('is drawn without a browser when the capture service %s (RER-2132)', async (_what, answer) => {
        respond(answer)

        const url = new URL((await alertHeadBanner(CHATGPT, { brand: AGENCY, workspaceId: 7, locale: 'ar' }, 1_000)) as string)

        expect([url.origin, url.pathname]).toEqual(['https://agents.nordlys.no', '/email/alert-head'])
        expect(readAlertHeadRequest(url.searchParams)).toMatchObject({ ...CHATGPT, dir: 'rtl', workspaceId: 7 })
    })

    it('falls back on the usual banner when nothing can be signed, and never throws', async () => {
        vi.stubEnv('BOARD_IMAGE_SECRET', '')
        respond({ status: 200 })
        await expect(alertHeadBanner(CHATGPT, { brand: RERUN_BRAND, workspaceId: 7, locale: 'en' }, 1_000)).resolves.toBeUndefined()
    })
})
