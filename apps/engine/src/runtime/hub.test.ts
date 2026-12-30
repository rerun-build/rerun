import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-hub-'))
process.env.RERUN_HUB_BASE_URL = 'https://hub.test/'
process.env.RERUN_API_KEY = 'engine-token'

const { afterEach, describe, expect, it, vi } = await import('vitest')
const { callHub } = await import('./hub.js')
const { HUB_ROUTES, hubBaseUrl, hubFetch, hubLinked, hubRead } = await import('./hub-fetch.js')
const { FOREMAN_HUB_TOKEN_HEADER, RUN_PERSON_HEADER } = await import('@rerun/contracts')

const originalFetch = globalThis.fetch

function mockFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
    const fn = vi.fn(impl)
    globalThis.fetch = fn as unknown as typeof fetch
    return fn
}

afterEach(() => {
    globalThis.fetch = originalFetch
    vi.useRealTimers()
})

describe('callHub', () => {
    it('posts the tool call to the hub as the calling agent and returns its JSON', async () => {
        const fetchMock = mockFetch(async () => Response.json({ services: ['stripe'] }))

        const result = await callHub({ id: 'agent-1' }, 'search_services', { query: 'pay' })

        expect(result).toEqual({ services: ['stripe'] })
        const [url, init] = fetchMock.mock.calls[0]
        expect(url).toBe('https://hub.test/api/hub')
        expect(init.method).toBe('POST')
        expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer engine-token', 'x-rerun-agent': 'agent-1' })
        expect(JSON.parse(init.body as string)).toEqual({ tool: 'search_services', args: { query: 'pay' } })
    })

    it('hands back the token of the foreman brief, and none for a caller without one', async () => {
        const fetchMock = mockFetch(async () => Response.json({}))

        await callHub({ id: 'foreman', brief: { instructions: 'x', tools: [], hubToken: 'signed-by-hub' } }, 'list_agents', {})
        await callHub({ id: 'foreman', brief: { instructions: 'x', tools: [] } }, 'list_agents', {})

        expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer engine-token', 'x-rerun-agent': 'foreman', [FOREMAN_HUB_TOKEN_HEADER]: 'signed-by-hub' })
        expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty(FOREMAN_HUB_TOKEN_HEADER)
    })

    it("hands back the token a coworker's run was given, before any brief's", async () => {
        const fetchMock = mockFetch(async () => Response.json({}))

        await callHub({ id: 'agent-1', hubToken: 'signed-for-ann' }, 'search_services', {})
        await callHub({ id: 'foreman', hubToken: 'from-the-call', brief: { instructions: 'x', tools: [], hubToken: 'from-the-brief' } }, 'list_agents', {})

        expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ 'x-rerun-agent': 'agent-1', [FOREMAN_HUB_TOKEN_HEADER]: 'signed-for-ann' })
        expect(fetchMock.mock.calls[1][1].headers).toMatchObject({ [FOREMAN_HUB_TOKEN_HEADER]: 'from-the-call' })
    })

    it('names the person of a run that has no token to hand back, and only then', async () => {
        const fetchMock = mockFetch(async () => Response.json({}))

        await callHub({ id: 'agent-1', personId: 'member-b' }, 'search_services', {})
        await callHub({ id: 'agent-1', personId: 'member-b', hubToken: 'signed-for-b' }, 'search_services', {})

        expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ [RUN_PERSON_HEADER]: 'member-b' })
        expect(fetchMock.mock.calls[1][1].headers).toMatchObject({ [FOREMAN_HUB_TOKEN_HEADER]: 'signed-for-b' })
        expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty(RUN_PERSON_HEADER)
    })

    it('includes the response body in the error of a failed call', async () => {
        mockFetch(async () => new Response('tool not allowed', { status: 403 }))

        await expect(callHub({ id: 'a' }, 't', {})).rejects.toThrow('Hub call failed (403): tool not allowed')
    })

    it('reports only the status when the failed call has no body', async () => {
        mockFetch(async () => new Response('', { status: 500 }))

        await expect(callHub({ id: 'a' }, 't', {})).rejects.toThrow(/^Hub call failed \(500\)$/)
    })

    it('reports only the status when the error body cannot be read', async () => {
        mockFetch(async () => ({ ok: false, status: 502, text: async () => Promise.reject(new Error('stream broke')) }) as unknown as Response)

        await expect(callHub({ id: 'a' }, 't', {})).rejects.toThrow(/^Hub call failed \(502\)$/)
    })

    it('aborts a call that outlives its timeout', async () => {
        vi.useFakeTimers()
        mockFetch(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener('abort', () => reject(new Error('aborted')))
                }),
        )

        const pending = callHub({ id: 'a' }, 't', {}, 1000)
        const assertion = expect(pending).rejects.toThrow('aborted')
        await vi.advanceTimersByTimeAsync(1000)
        await assertion
    })

    it('waits 20 seconds by default before aborting', async () => {
        vi.useFakeTimers()
        let aborted = false
        mockFetch(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener('abort', () => {
                        aborted = true
                        reject(new Error('aborted'))
                    })
                }),
        )

        const pending = callHub({ id: 'a' }, 't', {})
        const assertion = expect(pending).rejects.toThrow('aborted')
        await vi.advanceTimersByTimeAsync(19_999)
        expect(aborted).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        await assertion
    })
})

describe('hubFetch', () => {
    it('reaches a route of the hub with the engine key, without doubling the slash', async () => {
        const fetchMock = mockFetch(async () => Response.json({ ok: true }))

        const res = await hubFetch(HUB_ROUTES.engineBrand, {}, { timeoutMs: 1000 })

        expect(await res!.json()).toEqual({ ok: true })
        const [url, init] = fetchMock.mock.calls[0]
        expect(url).toBe('https://hub.test/api/engines/brand')
        expect(init.headers).toEqual({ Authorization: 'Bearer engine-token' })
        expect(init.signal).toBeInstanceOf(AbortSignal)
    })

    it('says a body is JSON, names the caller, and keeps the headers and options it was given', async () => {
        const fetchMock = mockFetch(async () => new Response(null, { status: 204 }))

        await hubFetch(HUB_ROUTES.paidData, { method: 'POST', body: '{}', headers: { 'x-extra': '1' }, cache: 'no-store' }, { caller: { id: 'foreman', brief: { instructions: 'x', tools: [], hubToken: 'signed' } }, timeoutMs: 1000 })

        const [url, init] = fetchMock.mock.calls[0]
        expect(url).toBe('https://hub.test/api/paid-data')
        expect(init).toMatchObject({ method: 'POST', body: '{}', cache: 'no-store' })
        expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer engine-token', 'x-rerun-agent': 'foreman', [FOREMAN_HUB_TOKEN_HEADER]: 'signed', 'x-extra': '1' })
    })

    it('aborts a request the hub has not answered within its timeout, and clears its timer once answered', async () => {
        vi.useFakeTimers()
        let reason: unknown
        mockFetch(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener('abort', () => {
                        reason = init.signal!.reason
                        reject(init.signal!.reason)
                    })
                }),
        )

        const pending = hubFetch(HUB_ROUTES.hub, {}, { timeoutMs: 500 })
        const assertion = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' })
        await vi.advanceTimersByTimeAsync(499)
        expect(reason).toBeUndefined()
        await vi.advanceTimersByTimeAsync(1)
        await assertion

        mockFetch(async () => Response.json({}))
        await hubFetch(HUB_ROUTES.hub, {}, { timeoutMs: 500 })
        expect(vi.getTimerCount()).toBe(0)
    })

    it('stops with the signal of the caller before its own timeout', async () => {
        mockFetch((_url, init) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))))
        const run = new AbortController()

        const pending = hubFetch(HUB_ROUTES.fetch, {}, { timeoutMs: 60_000, signal: run.signal })
        run.abort(new Error('stopped'))

        await expect(pending).rejects.toThrow('stopped')
    })

    it('knows the hub it is linked to', () => {
        expect(hubLinked()).toBe(true)
        expect(hubBaseUrl()).toBe('https://hub.test')
    })

    it('names every route under /api/', () => {
        for (const route of Object.values(HUB_ROUTES)) expect(route).toMatch(/^\/api\/[a-z-]+(\/[a-z-]+)*$/)
    })
})

describe('hubRead', () => {
    function stalledBody(init: RequestInit): Response {
        return new Response(
            new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode('{"partial":'))
                    init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason))
                },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        )
    }

    it('hands back what it read of the answer', async () => {
        mockFetch(async () => Response.json({ models: ['a'] }))

        expect(await hubRead(HUB_ROUTES.llmModels, {}, { timeoutMs: 1000 }, res => res.json())).toEqual({ value: { models: ['a'] } })
    })

    it('aborts a body the hub stalls on after its headers, once the timeout is up', async () => {
        vi.useFakeTimers()
        let signal: AbortSignal | undefined
        mockFetch(async (_url, init) => {
            signal = init.signal!
            return stalledBody(init)
        })

        let settled = false
        const outcome = hubRead(HUB_ROUTES.hub, {}, { timeoutMs: 500 }, res => res.json()).then(
            () => 'read',
            (err: unknown) => err,
        )
        void outcome.then(() => (settled = true))
        await vi.advanceTimersByTimeAsync(499)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)

        expect(await outcome).not.toBe('read')
        expect(signal!.aborted).toBe(true)
        expect((signal!.reason as DOMException).name).toBe('TimeoutError')
        expect(vi.getTimerCount()).toBe(0)
    })

    it('keeps its timer until the body is read, then clears it', async () => {
        vi.useFakeTimers()
        let release: () => void = () => {}
        mockFetch(async () => Response.json({ ok: true }))

        const pending = hubRead(HUB_ROUTES.embed, {}, { timeoutMs: 500 }, async res => {
            await new Promise<void>(resolve => (release = resolve))
            return res.json()
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(vi.getTimerCount()).toBe(1)
        release()
        expect(await pending).toEqual({ value: { ok: true } })
        expect(vi.getTimerCount()).toBe(0)
    })

    it('clears its timer when the read throws', async () => {
        vi.useFakeTimers()
        mockFetch(async () => new Response('not json'))

        await expect(hubRead(HUB_ROUTES.engineBrand, {}, { timeoutMs: 500 }, res => res.json())).rejects.toThrow()
        expect(vi.getTimerCount()).toBe(0)
    })
})
