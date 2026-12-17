import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase } from '@/test/supabase-fake'

const mocks = vi.hoisted(() => ({ report: vi.fn(), kept: vi.fn(), afterTasks: [] as Promise<unknown>[], service: null as ReturnType<typeof fakeSupabase> | null }))

vi.mock('@rerun/cloud/meta-conversions', () => ({ reportServerAdConversion: mocks.report, adClicksKept: mocks.kept }))
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<typeof import('next/server')>()), after: (task: () => Promise<unknown>) => void mocks.afterTasks.push(task()) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => mocks.service!.client }))

import { forgetRefusedAdClick, reportSignupConversion, reportStoredConversion, requestAdContext } from './server-conversions'

const cookieJar = (values: Record<string, string>) => ({ get: (name: string) => (name in values ? { value: values[name] } : undefined) })
const request = (values: Record<string, string>, ip = '203.0.113.9') => requestAdContext(new Headers({ 'x-real-ip': ip, 'user-agent': 'Safari' }), cookieJar(values))

const account = { id: 'user-1', email: 'Ada@Example.com' }
const trial = { event: 'StartTrial', eventId: 'trial_sub_1', value: 29, currency: 'USD' } as const

beforeEach(() => {
    mocks.report.mockReset()
    mocks.kept.mockReset().mockReturnValue(true)
    mocks.afterTasks = []
    mocks.service = fakeSupabase()
})

describe('requestAdContext', () => {
    it("keeps Meta's cookies, the address and the browser of the request", () => {
        expect(request({ _fbp: 'fb.1.1.111', _fbc: 'fb.1.2.abc' })).toEqual({ fbp: 'fb.1.1.111', fbc: 'fb.1.2.abc', clientIp: '203.0.113.9', userAgent: 'Safari' })
    })

    it('rebuilds the click from the fbclid of the attribution when the pixel never wrote it', () => {
        const context = request({ rr_last_attribution: JSON.stringify({ fbclid: 'IwAR-last' }), rr_attribution: JSON.stringify({ fbclid: 'IwAR-first' }) })
        expect(context?.fbc).toMatch(/^fb\.1\.\d+\.IwAR-last$/)
    })

    it('keeps nothing of a visitor who refused the cookies', () => {
        expect(request({ 'rerun-consent': 'v1:denied:1', _fbp: 'fb.1.1.111' })).toBeNull()
    })

    it('leaves out an address the proxy could not tell', () => {
        expect(request({}, '')?.clientIp).toBeNull()
    })
})

describe('reportSignupConversion', () => {
    it('keeps the click of the new account and reports the registration with it', async () => {
        const context = { fbp: 'fb.1.1.111', fbc: null, clientIp: '203.0.113.9', userAgent: 'Safari' }
        await reportSignupConversion(account, context, { event: 'CompleteRegistration', eventId: 'reg_user-1', contentName: 'self_serve' }, 'https://app.rerun.build/')

        expect(mocks.service!.writes('ad_click_contexts').map(write => write.payload)).toEqual([{ user_id: 'user-1', fbp: 'fb.1.1.111', fbc: null, client_ip: '203.0.113.9', user_agent: 'Safari' }])
        expect(mocks.report).toHaveBeenCalledWith(expect.objectContaining({ conversion: expect.objectContaining({ eventId: 'reg_user-1' }), user: { userId: 'user-1', email: 'Ada@Example.com', ...context }, sourceUrl: 'https://app.rerun.build/' }))
    })

    it('keeps no address nor browser where nothing would read them (self-hosted, no token)', async () => {
        mocks.kept.mockReturnValue(false)
        await reportSignupConversion(account, { fbp: null, fbc: null, clientIp: '203.0.113.9', userAgent: 'Safari' }, { event: 'CompleteRegistration', eventId: 'reg_user-1' }, 'https://app.rerun.build/')
        expect(mocks.service!.writes('ad_click_contexts')).toEqual([])
    })
})

describe('forgetRefusedAdClick', () => {
    it('drops the click of a person who refused the cookies after signing up', async () => {
        forgetRefusedAdClick(cookieJar({ 'rerun-consent': 'v1:denied:1' }), 'user-1')
        await Promise.all(mocks.afterTasks)
        expect(mocks.service!.writes('ad_click_contexts')).toEqual([expect.objectContaining({ method: 'delete', filters: [{ table: 'ad_click_contexts', method: 'eq', args: ['user_id', 'user-1'] }] })])
    })

    it('leaves the click of anyone who did not refuse', async () => {
        forgetRefusedAdClick(cookieJar({ 'rerun-consent': 'v1:granted:1' }), 'user-1')
        forgetRefusedAdClick(cookieJar({}), 'user-1')
        expect(mocks.afterTasks).toEqual([])
    })
})

describe('reportStoredConversion', () => {
    it('reports a payment with the click kept when the account was born', async () => {
        mocks.service = fakeSupabase(table => (table === 'ad_click_contexts' ? { data: { fbp: 'fb.1.1.111', fbc: 'fb.1.2.abc', client_ip: '203.0.113.9', user_agent: 'Safari' } } : undefined))
        await expect(reportStoredConversion(account, trial)).resolves.toBe(true)
        expect(mocks.report).toHaveBeenCalledWith(expect.objectContaining({ conversion: trial, user: { userId: 'user-1', email: 'Ada@Example.com', fbp: 'fb.1.1.111', fbc: 'fb.1.2.abc', clientIp: '203.0.113.9', userAgent: 'Safari' } }))
    })

    it('tells nothing of an account born before its click was kept, or that refused the cookies', async () => {
        await expect(reportStoredConversion(account, trial)).resolves.toBe(false)
        expect(mocks.report).not.toHaveBeenCalled()
    })

    it('never throws when the ads cannot be reached', async () => {
        mocks.service = fakeSupabase(() => ({ data: { fbp: null, fbc: null, client_ip: null, user_agent: null } }))
        mocks.report.mockRejectedValue(new Error('meta down'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        await expect(reportStoredConversion(account, trial)).resolves.toBe(true)
    })
})
