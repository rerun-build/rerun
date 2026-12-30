import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RefusalError } from '@/hooks/useErrorText'

vi.unmock('@/lib/reads/read-from-hub')
const { readFromHub } = await import('./read-from-hub')

const never = (init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)))

describe('readFromHub', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('sends the read and its arguments in the body, never in the address', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: { entries: [], path: 'contracts' } }))
        await expect(readFromHub('agentFiles', 'agent-1', 'contracts', false)).resolves.toEqual({ entries: [], path: 'contracts' })
        const [url, init] = fetch.mock.calls[0]
        expect(url).toBe('/api/reads')
        expect(JSON.parse(String(init?.body))).toEqual({ name: 'agentFiles', args: ['agent-1', 'contracts', false] })
    })

    it('rejects with the code of a refusal', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ error: 'coworkerNotFound' }))
        await expect(readFromHub('agentFiles', 'agent-1', '', false)).rejects.toMatchObject({ refusal: { code: 'coworkerNotFound' } })
    })

    it('leaves the screen its own words when the hub failed', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('no', { status: 504 })).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(Response.json({ error: 'generic' }))
        for (let request = 0; request < 3; request++) {
            const failure = await readFromHub('catalogSearch', 'agent-1', 'crm').catch((err: unknown) => err)
            expect(failure).toBeInstanceOf(RefusalError)
            expect(failure).toMatchObject({ refusal: {} })
        }
    })

    it('gives up after 15 s, and the next attempt does not wait behind it', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) => never(init))
        const stuck = readFromHub('catalogSearch', 'agent-1', 'crm').catch((err: unknown) => err)
        let settled = false
        void stuck.then(() => (settled = true))
        await vi.advanceTimersByTimeAsync(14_900)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(200)
        expect(await stuck).toMatchObject({ refusal: {}, message: 'catalogSearch: no answer after 15 s' })
        expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)

        fetch.mockResolvedValueOnce(Response.json({ data: [] }))
        await expect(readFromHub('catalogSearch', 'agent-1', 'crm')).resolves.toEqual([])
    })
})
