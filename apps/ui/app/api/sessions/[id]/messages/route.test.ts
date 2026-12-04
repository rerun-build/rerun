import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ readSessionPage: vi.fn() }))

vi.mock('@/app/api/_services/conversation.service', () => ({ readSessionPage: mocks.readSessionPage }))

const { UnauthenticatedError } = await import('@/app/api/_auth/ownership')
const { GET } = await import('./route')

const older = (query: string, id = 'session-1') => GET(new Request(`https://app.rerun.build/api/sessions/${id}/messages${query}`), { params: Promise.resolve({ id }) })

describe('GET /api/sessions/:id/messages', () => {
    beforeEach(() => {
        mocks.readSessionPage.mockReset()
    })

    it('answers the turns before the first message the chat holds', async () => {
        const page = { messages: [{ id: 'engine-u5', role: 'user', parts: [] }], olderCursor: 'engine-u5' }
        mocks.readSessionPage.mockResolvedValue(page)

        const response = await older('?before=engine-u9')

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual(page)
        expect(mocks.readSessionPage).toHaveBeenCalledWith('session-1', 'engine-u9')
    })

    it('refuses a read without a message to start from', async () => {
        expect((await older('')).status).toBe(400)
        expect(mocks.readSessionPage).not.toHaveBeenCalled()
    })

    it('answers 404 once that message is gone, 401 signed out, 503 when the machine does not answer', async () => {
        mocks.readSessionPage.mockResolvedValueOnce(null)
        expect((await older('?before=engine-gone')).status).toBe(404)
        mocks.readSessionPage.mockRejectedValueOnce(new UnauthenticatedError())
        expect((await older('?before=engine-u9')).status).toBe(401)
        mocks.readSessionPage.mockRejectedValueOnce(new Error('fetch failed'))
        expect((await older('?before=engine-u9')).status).toBe(503)
    })
})
