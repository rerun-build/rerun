import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-notify-'))
process.env.RERUN_HUB_BASE_URL = 'https://hub.test/'
process.env.RERUN_API_KEY = 'engine-token'

const { afterEach, describe, expect, it, vi } = await import('vitest')
const { sendNotification } = await import('./notify.js')
const { notifyTools } = await import('../tools/builtin/notify.js')

const originalFetch = globalThis.fetch

function mockFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
    const fn = vi.fn(impl)
    globalThis.fetch = fn as unknown as typeof fetch
    return fn
}

function hubDownFor(failures: number, failure: (init: RequestInit) => Promise<Response>) {
    let calls = 0
    return mockFetch(async (_url, init) => (++calls <= failures ? failure(init) : new Response(null, { status: 202 })))
}
const stalls = (init: RequestInit) => new Promise<Response>((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))

afterEach(() => {
    globalThis.fetch = originalFetch
    vi.useRealTimers()
})

describe('sendNotification', () => {
    it('posts to the engine webhook without doubling the trailing slash, with the bearer token', async () => {
        const fetchMock = mockFetch(async () => new Response(null, { status: 204 }))

        const result = await sendNotification({ kind: 'info', agentId: 'a1', message: 'hello' })

        expect(result).toEqual({ delivered: true })
        const [url, init] = fetchMock.mock.calls[0]
        expect(url).toBe('https://hub.test/api/webhooks/engine')
        expect(init.method).toBe('POST')
        expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer engine-token' })
        expect(init.signal).toBeInstanceOf(AbortSignal)
    })

    it('fills every optional field of the payload with a default', async () => {
        const fetchMock = mockFetch(async () => new Response(null, { status: 200 }))

        await sendNotification({ kind: 'question', agentId: null, message: 'm' })

        const body = JSON.parse(fetchMock.mock.calls[0][1].body as string)
        expect(body).toEqual({
            event: 'agent.notification',
            kind: 'question',
            agentId: null,
            sessionId: null,
            runId: null,
            message: 'm',
            metadata: null,
            title: null,
            source: null,
            originAgentId: null,
            timestamp: expect.any(String),
        })
        expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false)
    })

    it('passes the given fields through unchanged', async () => {
        const fetchMock = mockFetch(async () => new Response(null, { status: 200 }))

        await sendNotification({ event: 'agent.session.created', kind: 'done', agentId: 'a', sessionId: 's', runId: 'r', message: 'm', metadata: { x: 1 }, title: 't', source: 'schedule', originAgentId: 'o' })

        expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({ event: 'agent.session.created', kind: 'done', agentId: 'a', sessionId: 's', runId: 'r', metadata: { x: 1 }, title: 't', source: 'schedule', originAgentId: 'o' })
    })

    it('reports the status of a refused delivery', async () => {
        mockFetch(async () => new Response('nope', { status: 503 }))

        expect(await sendNotification({ kind: 'info', agentId: 'a', message: 'm' })).toEqual({ delivered: false, reason: 'status 503' })
    })

    it('reports a network error instead of throwing', async () => {
        mockFetch(async () => {
            throw new Error('ECONNREFUSED')
        })

        expect(await sendNotification({ kind: 'info', agentId: 'a', message: 'm' })).toEqual({ delivered: false, reason: 'ECONNREFUSED' })
    })

    it('stringifies a thrown value that is not an Error', async () => {
        mockFetch(async () => {
            throw 'socket hang up'
        })

        expect(await sendNotification({ kind: 'info', agentId: 'a', message: 'm' })).toEqual({ delivered: false, reason: 'socket hang up' })
    })

    it('gives up on a hub that does not answer within 5 seconds', async () => {
        vi.useFakeTimers()
        mockFetch(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener('abort', () => reject(new Error('aborted by timeout')))
                }),
        )

        const pending = sendNotification({ kind: 'info', agentId: 'a', message: 'm' })
        await vi.advanceTimersByTimeAsync(4999)
        let settled = false
        void pending.then(() => (settled = true))
        await vi.advanceTimersByTimeAsync(0)
        expect(settled).toBe(false)

        await vi.advanceTimersByTimeAsync(1)
        expect(await pending).toEqual({ delivered: false, reason: 'aborted by timeout' })
    })
})

// RER-1630: the hub stalled a few minutes after a release, and the end of a run sent then was lost.
describe('sendNotification, sent again', () => {
    const runEnd = { event: 'agent.trigger.completed', kind: 'done', agentId: 'a1', sessionId: 's1', runId: 'r1', message: 'done' } as const
    const retry = { delaysMs: [30_000, 120_000] }

    it('sends the same end again once the hub answers after a timeout', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(1, stalls)

        const pending = sendNotification(runEnd, retry)
        await vi.advanceTimersByTimeAsync(5_000)
        expect(await pending).toEqual({ delivered: false, reason: 'The operation was aborted due to timeout', pending: true })
        await vi.advanceTimersByTimeAsync(30_000)

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body)
    })

    it('tries again after a 5xx, until its last delay', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(10, async () => new Response(null, { status: 503 }))

        await sendNotification(runEnd, retry)
        await vi.advanceTimersByTimeAsync(30_000 + 120_000 + 60_000)

        expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('never sends again what the hub refused', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(1, async () => new Response(null, { status: 400 }))

        await sendNotification(runEnd, retry)
        await vi.advanceTimersByTimeAsync(200_000)

        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('stops sending an end a later run of its conversation made stale', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(10, async () => new Response(null, { status: 503 }))

        await sendNotification(runEnd, { ...retry, superseded: async () => true })
        await vi.advanceTimersByTimeAsync(200_000)

        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('sends it again when it cannot tell whether a later run started', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(1, async () => new Response(null, { status: 503 }))

        await sendNotification(runEnd, { ...retry, superseded: () => Promise.reject(new Error('database locked')) })
        await vi.advanceTimersByTimeAsync(30_000)

        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('sends once without a retry asked', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(1, async () => new Response(null, { status: 503 }))

        await sendNotification(runEnd)
        await vi.advanceTimersByTimeAsync(200_000)

        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})

// RER-1863: at the top of the hour the hub recorded and rang a notify_user after more than 5 s. The coworker
// was told it was lost, said so to its owner and sent it again, who got it twice.
describe('notify_user, a hub slow to answer', () => {
    function notify(message: string) {
        const tool = notifyTools({ agent: { id: 'a1' }, sessionId: 's1', runId: 'r1' } as never).notify_user as unknown as { execute: (input: unknown, options: unknown) => Promise<string>; inputSchema: { parse: (input: unknown) => unknown } }
        return tool.execute(tool.inputSchema.parse({ message }), { toolCallId: 'c', messages: [] })
    }

    it('tells the coworker the notification is on its way, and sends the same one again in the background', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(1, stalls)

        const answer = notify('Trip Line weekly report')
        await vi.advanceTimersByTimeAsync(5_000)
        expect(await answer).not.toMatch(/not delivered/i)
        expect(await answer).toMatch(/do not send it again/i)
        await vi.advanceTimersByTimeAsync(30_000)

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body)
    })

    it('says it was not delivered, and sends nothing again, when the hub refused it', async () => {
        vi.useFakeTimers()
        const fetchMock = hubDownFor(1, async () => new Response(null, { status: 400 }))

        expect(await notify('Trip Line weekly report')).toBe('Notification not delivered (status 400). Continue without it.')
        await vi.advanceTimersByTimeAsync(200_000)

        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})
