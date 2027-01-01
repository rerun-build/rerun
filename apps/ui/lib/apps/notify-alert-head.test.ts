import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { notifyWorkspace, type AppNotice } from './notify'

const { sent, brands } = vi.hoisted(() => ({ sent: [] as string[], brands: { current: undefined as unknown } }))
vi.mock('@/app/api/_auth/workspace-members', () => ({ membersWithPermission: async () => ['user-1'] }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => brands.current }))
vi.mock('@/lib/email/client', () => ({
    TRANSACTIONAL_FROM: 'Rerun <hello@example.com>',
    REPLY_TO: 'help@example.com',
    getResendClient: () => ({ emails: { send: async ({ html }: { html: string }) => void sent.push(html) } }),
    redirectDelivery: (to: string, subject: string) => ({ to, subject }),
}))
vi.mock('@/lib/email/throttle', () => ({ sendThrottled: (send: () => unknown) => send() }))
vi.mock('@/lib/email/unsubscribeToken', () => ({ buildUnsubscribeUrl: () => 'https://app.test/unsubscribe?t=1', listUnsubscribeHeaders: () => ({}) }))
vi.mock('@/ee/lib/lifecycle/recipient', () => ({ loadRecipient: async () => ({ email: 'person@example.com' }) }))
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'en' }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: async () => ({ data: [{ id: 'user-1', email_notification_prefs: null }] }), selectMaybeSingle: async () => ({ data: { organization_id: null } }) }))

const supabase = { from: () => ({ insert: async () => ({ error: null }) }) } as never
const AGENCY: Brand = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', appUrl: 'https://agents.nordlys.no' }
const NOTICE: AppNotice = { app: 'linkedin', appName: 'LinkedIn Pro', message: 'LinkedIn slowed the account down.', copy: { key: 'rateLimited', values: { provider: 'LinkedIn', account: 'none' } }, email: true }

// A hundred times faster than the clock, the sender's patience included.
const SPEED = 100

// The capture service under load: it answers, but only after `seconds`.
function captureTakes(seconds: number) {
    const abortAfter = AbortSignal.timeout.bind(AbortSignal)
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => abortAfter(ms / SPEED))
    vi.spyOn(globalThis, 'fetch').mockImplementation(
        (_url, init) =>
            new Promise((resolve, reject) => {
                const timer = setTimeout(() => resolve(new Response('png')), (seconds * 1_000) / SPEED)
                init?.signal?.addEventListener('abort', () => {
                    clearTimeout(timer)
                    reject(init.signal?.reason)
                })
            }),
    )
}

const pictureOf = (html: string) => {
    const src = /<img[^>]*src="([^"]*\/(?:email\/art|email\/alert-head|og\/alert-head)\?[^"]*)"/.exec(html)?.[1]
    return src ? new URL(src.replaceAll('&amp;', '&')) : undefined
}

beforeEach(() => {
    sent.length = 0
    vi.stubEnv('BOARD_IMAGE_SECRET', 'test-secret')
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
})

describe.each([
    ['Rerun', RERUN_BRAND, null],
    ['a white label', AGENCY, '7'],
])('the picture of an app notice sent by %s', (_who, brand, workspace) => {
    beforeEach(() => {
        brands.current = brand
    })

    it('is the capture when it comes back in time', async () => {
        captureTakes(2)
        await notifyWorkspace(supabase, 7, NOTICE)
        expect(pictureOf(sent[0])?.pathname).toBe('/og/alert-head')
    })

    it('keeps the app’s logo when the capture is late, never the old stripe (RER-2132)', async () => {
        captureTakes(61)
        await notifyWorkspace(supabase, 7, NOTICE)
        const picture = pictureOf(sent[0])
        expect(picture?.pathname).toBe('/email/alert-head')
        expect([picture?.searchParams.get('app'), picture?.searchParams.get('ws')]).toEqual(['linkedin-pro', workspace])
    })
})
