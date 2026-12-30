import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RefusalError } from '@/hooks/useErrorText'

vi.unmock('@/lib/boot/read-boot-part')
const { readBootPart, readBootPartFor } = await import('./read-boot-part')

function ndjson(lines: unknown[], { split = false } = {}): Response {
    const text = lines.map(line => `${JSON.stringify(line)}\n`).join('')
    const chunks = split ? [text.slice(0, 7), text.slice(7)] : [text]
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
            controller.close()
        },
    })
    return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
}

describe('readBootPart', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }))
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('gathers the parts asked together into one GET and hands each its own line', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(ndjson([{ key: 'agentThreads:foreman', data: { threads: [] } }, { key: 'machineDisk', data: null }], { split: true }))
        const disk = readBootPart('machineDisk')
        const threads = readBootPartFor('agentThreads', 'foreman')
        await vi.runAllTimersAsync()
        await expect(disk).resolves.toBeNull()
        await expect(threads).resolves.toEqual({ threads: [] })
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(String(fetch.mock.calls[0][0])).toBe('/api/bootstrap?parts=machineDisk,agentThreads:foreman')
    })

    it('answers two readers of the same part from one line', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(ndjson([{ key: 'brainProposals', data: 3 }]))
        const first = readBootPart('brainProposals')
        const second = readBootPart('brainProposals')
        await vi.runAllTimersAsync()
        expect(await Promise.all([first, second])).toEqual([3, 3])
        expect(String(fetch.mock.calls[0][0])).toBe('/api/bootstrap?parts=brainProposals')
    })

    it('rejects the part whose action refused, and only that one', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(ndjson([{ key: 'changelog', error: 'notMember' }, { key: 'agentIdeas', data: null }]))
        const changelog = expect(readBootPart('changelog')).rejects.toThrow('changelog: notMember')
        const ideas = expect(readBootPart('agentIdeas')).resolves.toBeNull()
        await vi.runAllTimersAsync()
        await Promise.all([changelog, ideas])
    })

    it('rejects every part when the request fails, and a part the answer left out', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('no', { status: 401 })).mockResolvedValueOnce(ndjson([]))
        const disk = expect(readBootPart('machineDisk')).rejects.toThrow('401')
        await vi.runAllTimersAsync()
        await disk
        const recap = expect(readBootPart('machineSaturation')).rejects.toThrow('unanswered')
        await vi.runAllTimersAsync()
        await recap
    })

    // A screen prints the message of any other error as it is: 'bootstrap answered 502', in English.
    it('leaves the screen its own words when the hub gave no reason', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('no', { status: 502 })).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ndjson([]))
        for (let request = 0; request < 3; request++) {
            const failure = readBootPart('machineDisk').catch((err: unknown) => err)
            await vi.runAllTimersAsync()
            expect(await failure).toBeInstanceOf(RefusalError)
            expect(await failure).toMatchObject({ refusal: {} })
        }
    })

    it('gives up after 15 s on the parts still out, keeps the ones that came, and asks again afresh', async () => {
        const signals: (AbortSignal | null | undefined)[] = []
        const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_input, init) => {
            signals.push(init?.signal)
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ key: 'machineDisk', data: null })}\n`))
                    init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason))
                },
            })
            return new Response(body)
        })
        const disk = readBootPart('machineDisk')
        const stuck = readBootPart('agentIdeas').catch((err: unknown) => err)
        let settled = false
        void stuck.then(() => (settled = true))
        await vi.advanceTimersByTimeAsync(14_000)
        await expect(disk).resolves.toBeNull()
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1_100)
        expect(await stuck).toMatchObject({ refusal: {}, message: 'agentIdeas: no answer after 15 s' })
        expect(signals[0]?.aborted).toBe(true)

        fetch.mockResolvedValueOnce(ndjson([{ key: 'agentIdeas', data: null }]))
        const again = readBootPart('agentIdeas')
        await vi.advanceTimersByTimeAsync(20)
        await expect(again).resolves.toBeNull()
        expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('splits a list too long for one GET, and refuses an id of another shape on its own', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
            const keys = new URL(String(input), 'http://hub.test').searchParams.get('parts')!.split(',')
            return ndjson(keys.map(key => ({ key, data: key })))
        })
        const reads = Array.from({ length: 30 }, (_, index) => readBootPartFor('agentContext', `agent-${index}`))
        const odd = expect(readBootPartFor('agentContext', 'not/an/id')).rejects.toThrow('invalidRequest')
        await vi.runAllTimersAsync()
        await odd
        expect(await Promise.all(reads)).toEqual(Array.from({ length: 30 }, (_, index) => `agentContext:agent-${index}`))
        expect(fetch).toHaveBeenCalledTimes(2)
        expect(new URL(String(fetch.mock.calls[0][0]), 'http://hub.test').searchParams.get('parts')!.split(',')).toHaveLength(24)
    })
})
