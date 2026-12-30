import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { countingStream, FIFTY_MB } from '@/test/oversized-body'

const mocks = vi.hoisted(() => ({ emailExpertHireRequest: vi.fn() }))
vi.mock('@/ee/services/expert-hire-request.service', () => mocks)

const { POST } = await import('./route')

const REQUEST_ID = '00000000-0000-4000-8000-000000000001'

const postText = (body: BodyInit, secret?: string) =>
    POST(new Request('https://app.rerun.test/api/public/experts/hire-requests', { method: 'POST', headers: secret ? { 'x-experts-secret': secret } : {}, body, duplex: 'half' } as RequestInit))
const post = (body: unknown, secret?: string) => postText(JSON.stringify(body), secret)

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
        expect((await postText('{"requestId":', 'shared')).status).toBe(400)
    })

    it('are refused to a body far too large, which stops being read', async () => {
        const body = countingStream(FIFTY_MB)
        expect((await postText(body.stream, 'shared')).status).toBe(413)
        expect(body.pulled()).toBeLessThan(1024 * 1024)
        expect(mocks.emailExpertHireRequest).not.toHaveBeenCalled()
    })
})
