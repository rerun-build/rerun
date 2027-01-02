import { describe, expect, it } from 'vitest'
import { installerUrl, submitToStore } from '../scripts/store-submit'

const credentials = { tenantId: 'tenant', clientId: 'client', clientSecret: 'secret', sellerId: 'seller', productId: 'product' }
const PRODUCT = 'https://api.store.microsoft.com/submission/v1/product/product'

type Call = { method: string; url: string; body?: unknown; headers?: Record<string, string> }

type StatusAnswer = { responseData: { isReady: boolean; ongoingSubmissionId?: string }; errors?: { code: string; message?: string; target?: string }[] }

const ready: StatusAnswer = { responseData: { isReady: true, ongoingSubmissionId: '' } }

// The Store's real envelope: the errors sit next to responseData, even when isSuccess is true.
function fakeStore(statuses: StatusAnswer[] = [ready, ready]) {
    const calls: Call[] = []
    const packages = [
        { packageId: 'p-x64', packageUrl: 'https://downloads.rerun.build/desktop/stable/rerun-0.19.1-win-x64.exe', architectures: ['X64'], languages: ['en-us'], installerParameters: '/S', isSilentInstall: false, packageType: 'exe' },
        { packageId: 'p-arm', packageUrl: 'https://downloads.rerun.build/desktop/stable/rerun-0.19.1-win-arm64.exe', architectures: ['Arm64'], languages: ['en-us'], installerParameters: '/S', isSilentInstall: false, packageType: 'exe' },
    ]
    const queue = [...statuses]
    const ok = (responseData: unknown, errors: unknown[] = []) => new Response(JSON.stringify({ isSuccess: true, responseData, errors }), { status: 200 })
    const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined, headers: init?.headers as Record<string, string> })
        if (url.startsWith('https://login.microsoftonline.com/')) return new Response(JSON.stringify({ access_token: 'token' }), { status: 200 })
        if (url === `${PRODUCT}/status`) {
            const answer = queue.shift() ?? ready
            return ok(answer.responseData, answer.errors)
        }
        if (url === `${PRODUCT}/packages` && method === 'GET') return ok({ packages })
        if (url === `${PRODUCT}/submit`) return ok({ submissionId: 'sub-1' })
        return ok({})
    }
    let clock = 0
    return { calls, fetchImpl, sleep: async (ms: number) => void (clock += ms), now: () => clock }
}

describe('the Microsoft Store submission', () => {
    it('names the versioned installer of each architecture, never the fixed one', () => {
        expect(installerUrl('https://downloads.rerun.build/desktop/stable/', 'rerun', '0.20.0', 'arm64')).toBe('https://downloads.rerun.build/desktop/stable/rerun-0.20.0-win-arm64.exe')
    })

    it('points each package at the new version, commits, then submits', async () => {
        const store = fakeStore()
        const result = await submitToStore({ version: '0.20.0', feedUrl: 'https://downloads.rerun.build/desktop/stable', credentials, ...store })

        expect(result).toEqual({
            submissionId: 'sub-1',
            packageUrls: ['https://downloads.rerun.build/desktop/stable/rerun-0.20.0-win-x64.exe', 'https://downloads.rerun.build/desktop/stable/rerun-0.20.0-win-arm64.exe'],
        })
        expect(store.calls.map((call) => `${call.method} ${call.url.replace(PRODUCT, '')}`)).toEqual([
            'POST https://login.microsoftonline.com/tenant/oauth2/v2.0/token',
            'GET /status',
            'GET /packages',
            'PATCH /packages/p-x64',
            'PATCH /packages/p-arm',
            'POST /packages/commit',
            'GET /status',
            'POST /submit',
        ])
        const patch = store.calls.find((call) => call.url.endsWith('/packages/p-x64'))
        expect(patch?.body).toMatchObject({ packageUrl: 'https://downloads.rerun.build/desktop/stable/rerun-0.20.0-win-x64.exe', installerParameters: '/S', languages: ['en-us'] })
        expect(patch?.headers).toMatchObject({ authorization: 'Bearer token', 'x-seller-account-id': 'seller' })
    })

    it('commits once more when the Store could not fetch the packages', async () => {
        const uploadError: StatusAnswer = { responseData: { isReady: false, ongoingSubmissionId: '' }, errors: [{ code: 'packageuploaderror', message: 'could not download the package', target: 'packages' }] }
        const store = fakeStore([ready, uploadError, ready])
        await submitToStore({ version: '0.20.0', feedUrl: 'https://downloads.rerun.build/desktop/stable', credentials, ...store })
        expect(store.calls.filter((call) => call.url.endsWith('/packages/commit'))).toHaveLength(2)
    })

    it('gives up with the reason of the Store when the packages fail twice', async () => {
        const uploadError: StatusAnswer = { responseData: { isReady: false, ongoingSubmissionId: '' }, errors: [{ code: 'packageuploaderror', message: 'could not download the package', target: 'packages' }] }
        const store = fakeStore([ready, uploadError, uploadError])
        await expect(submitToStore({ version: '0.20.0', feedUrl: 'https://downloads.rerun.build/desktop/stable', credentials, ...store })).rejects.toThrow('the Store could not take the packages: packageuploaderror: could not download the package')
        expect(store.calls.some((call) => call.url.endsWith('/submit'))).toBe(false)
    })

    it('stops at once on an error outside the packages', async () => {
        const store = fakeStore([{ responseData: { isReady: false, ongoingSubmissionId: '' }, errors: [{ code: 'badrequest', message: 'the listing has no screenshot', target: 'listings' }] }])
        await expect(submitToStore({ version: '0.20.0', feedUrl: 'https://downloads.rerun.build/desktop/stable', credentials, ...store })).rejects.toThrow('the Store refused the draft: badrequest: the listing has no screenshot')
        expect(store.calls.some((call) => call.method === 'PATCH')).toBe(false)
    })

    it('stops before touching the packages while a submission is still in certification', async () => {
        const store = fakeStore(Array.from({ length: 100 }, () => ({ responseData: { isReady: false, ongoingSubmissionId: 'sub-0' } })))
        await expect(submitToStore({ version: '0.20.0', feedUrl: 'https://downloads.rerun.build/desktop/stable', credentials, ...store })).rejects.toThrow('not ready after 10 min (submission sub-0 still in certification)')
        expect(store.calls.some((call) => call.method === 'PATCH')).toBe(false)
    })

    it('says what the Store refused', async () => {
        const store = fakeStore()
        const fetchImpl = async (input: string | URL | Request, init?: RequestInit) =>
            String(input).endsWith('/packages') && (init?.method ?? 'GET') === 'GET' ? new Response(JSON.stringify({ isSuccess: false, errors: [{ code: 'Unauthorized', message: 'no Manager role' }] }), { status: 403 }) : store.fetchImpl(input, init)
        await expect(submitToStore({ version: '0.20.0', feedUrl: 'https://downloads.rerun.build/desktop/stable', credentials, ...store, fetchImpl })).rejects.toThrow('GET /packages failed (403): Unauthorized: no Manager role')
    })
})
