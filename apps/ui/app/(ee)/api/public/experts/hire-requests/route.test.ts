import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ emailExpertHireRequest: vi.fn() }))
vi.mock('@/ee/services/expert-hire-request.service', () => mocks)

const { POST } = await import('./route')

const REQUEST_ID = '00000000-0000-4000-8000-000000000001'

const post = (body: unknown, secret?: string) =>
    POST(new Request('https://app.rerun.test/api/public/experts/hire-requests', { method: 'POST', headers: secret ? { 'x-experts-secret': secret } : {}, body: JSON.stringify(body) }))

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('EXPERTS_PREFILL_SECRET', 'shared')
    mocks.emailExpertHireRequest.mockResolvedValue('sent')
})
afterEach(() => vi.unstubAllEnvs())

describe('the emails of a hire request', () => {
    it('are sent for the landing alone', async () => {
        expect((await post({ requestId: REQUEST_ID })).status).toBe(401)
        expect((await post({ requestId: REQUEST_ID }, 'guess')).status).toBe(401)
        expect(mocks.emailExpertHireRequest).not.toHaveBeenCalled()

        const answer = await post({ requestId: REQUEST_ID }, 'shared')
        expect(await answer.json()).toEqual({ outcome: 'sent' })
        expect(mocks.emailExpertHireRequest).toHaveBeenCalledWith(REQUEST_ID)
    })

    it('are refused while the secret is not configured', async () => {
        vi.stubEnv('EXPERTS_PREFILL_SECRET', '')
        expect((await post({ requestId: REQUEST_ID }, 'shared')).status).toBe(500)
    })

    it('need the id of a request', async () => {
        expect((await post({}, 'shared')).status).toBe(400)
        expect((await post({ requestId: 'nope' }, 'shared')).status).toBe(400)
    })
})
