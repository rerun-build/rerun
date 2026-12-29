import { MESSAGE_PAGE_TURNS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ readSessionMessages: vi.fn(), readSessionTail: vi.fn() }))

vi.mock('@/app/api/_services/conversation.service', () => ({ readSessionMessages: mocks.readSessionMessages, readSessionTail: mocks.readSessionTail }))

const { UnauthenticatedError } = await import('@/app/api/_auth/ownership')
const { GET } = await import('./route')

const read = (query: string, id = 'session-1') => GET(new Request(`https://app.rerun.build/api/sessions/${id}/transcript${query}`), { params: Promise.resolve({ id }) })

describe('GET /api/sessions/:id/transcript', () => {
    beforeEach(() => {
        mocks.readSessionMessages.mockReset()
        mocks.readSessionTail.mockReset()
    })

    it('answers only what follows the last message of the user on screen', async () => {
        const tail = { messages: [{ id: 'engine-u9' }], olderCursor: 'engine-u9', from: 'engine-u9' }
        mocks.readSessionTail.mockResolvedValue(tail)

        const response = await read('?from=engine-u9')

        expect(await response.json()).toEqual(tail)
        expect(mocks.readSessionTail).toHaveBeenCalledWith('session-1', 'engine-u9', MESSAGE_PAGE_TURNS)
        expect(mocks.readSessionMessages).not.toHaveBeenCalled()
    })

    it('reads the last turns for a chat that holds no message of the user yet', async () => {
        mocks.readSessionTail.mockResolvedValue({ messages: [], olderCursor: null, from: null })
        await read('?from=')
        expect(mocks.readSessionTail).toHaveBeenCalledWith('session-1', null, MESSAGE_PAGE_TURNS)
    })

    it('reads as many turns as the chat asks to cover, within a page, or the default', async () => {
        mocks.readSessionTail.mockResolvedValue({ messages: [], olderCursor: null, from: null })
        await read('?from=&turns=45')
        expect(mocks.readSessionTail).toHaveBeenLastCalledWith('session-1', null, 45)
        for (const turns of ['0', '201', '2.5', 'lots']) {
            await read(`?from=&turns=${turns}`)
            expect(mocks.readSessionTail).toHaveBeenLastCalledWith('session-1', null, MESSAGE_PAGE_TURNS)
        }
    })

    it('answers the whole transcript to a tab opened before paging', async () => {
        mocks.readSessionMessages.mockResolvedValue([{ id: 'engine-u1' }])
        expect(await (await read('')).json()).toEqual([{ id: 'engine-u1' }])
    })

    it('answers 401 signed out, and 503 when the machine does not answer, never an empty conversation', async () => {
        mocks.readSessionTail.mockRejectedValueOnce(new UnauthenticatedError())
        expect((await read('?from=engine-u9')).status).toBe(401)
        mocks.readSessionTail.mockRejectedValueOnce(new Error('fetch failed'))
        expect((await read('?from=engine-u9')).status).toBe(503)
    })
})
