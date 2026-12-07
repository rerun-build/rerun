import { afterEach, describe, expect, it, vi } from 'vitest'

import { getSessionMessages } from './client'

afterEach(() => vi.unstubAllGlobals())

// A machine that stopped answering held the hub's request for as long as the network stack waits.
describe('reading a conversation from the engine', () => {
    it('gives up after a while instead of waiting on a machine that stopped answering', async () => {
        const fetchMock = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => Response.json({ messages: [] }))
        vi.stubGlobal('fetch', fetchMock)

        await getSessionMessages({ baseUrl: 'https://engine.test', apiKey: 'key' }, 'a1', 's1')

        expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
    })
})
