import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-api-request-'))
process.env.RERUN_API_KEY = ''

vi.mock('node:dns/promises', () => ({
    lookup: async (host: string) => [{ address: host.startsWith('internal.') ? '10.0.0.7' : '93.184.216.34', family: 4 }],
}))

const { afterEach, describe, expect, it } = await import('vitest')
const { vaultItemConfigSchema } = await import('@rerun/contracts')
const { apiRequestTools, urlUnder } = await import('./api-request.js')
type VaultApiItem = import('./api-request.js').VaultApiItem
type RunContext = import('../../runtime/context.js').RunContext

const originalFetch = globalThis.fetch
afterEach(() => {
    globalThis.fetch = originalFetch
})

const USER = 'planner'
const PASS = 's3cret-pass'
const BASIC = `Basic ${Buffer.from(`${USER}:${PASS}`).toString('base64')}`

function planningApi(overrides: Record<string, unknown> = {}): VaultApiItem {
    const config = vaultItemConfigSchema.parse({
        kind: 'secret',
        name: 'Planning API',
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
        api: { baseUrl: 'https://api.planning.test/v1', methods: ['GET', 'POST'], auth: { scheme: 'basic', usernameVar: 'PLANNING_API_USERNAME', passwordVar: 'PLANNING_API_PASSWORD' } },
        ...overrides,
    })
    return { id: 'item-1', config, env: { PLANNING_API_USERNAME: USER, PLANNING_API_PASSWORD: PASS } } as VaultApiItem
}

const ctxWith = (readOnly = false) => ({ agent: { id: 'planner-bot', env: {}, config: { readOnly, tools: {} } }, sessionId: 's', logger: { warn: () => {} } }) as unknown as RunContext

type Sent = { url: string; init: RequestInit }

function answering(response: () => Response): Sent[] {
    const sent: Sent[] = []
    globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
        sent.push({ url: String(url), init: init ?? {} })
        return response()
    }) as unknown as typeof fetch
    return sent
}

async function call(input: Record<string, unknown>, items: VaultApiItem[] = [planningApi()], readOnly = false): Promise<string> {
    return (await runTool(apiRequestTools(ctxWith(readOnly), items).api_request, input, { toolCallId: 'call-1', messages: [] })) as string
}

const headerOf = (sent: Sent, name: string) => new Headers(sent.init.headers).get(name)

describe('urlUnder', () => {
    const base = 'https://api.planning.test/v1'
    it.each([
        ['shifts', 'https://api.planning.test/v1/shifts'],
        ['/shifts?date=2027-01-04', 'https://api.planning.test/v1/shifts?date=2027-01-04'],
        ['', 'https://api.planning.test/v1'],
        ['?date=2027-01-04', 'https://api.planning.test/v1?date=2027-01-04'],
        ['/', 'https://api.planning.test/v1/'],
        ['search?next=%2Fpage%2F2', 'https://api.planning.test/v1/search?next=%2Fpage%2F2'],
        ['https://api.planning.test/v1/shifts/3', 'https://api.planning.test/v1/shifts/3'],
    ])('keeps %s under the address', (path, expected) => {
        expect(urlUnder(base, path)?.toString()).toBe(expected)
    })

    it('takes the root of a host as an address', () => {
        expect(urlUnder('https://api.planning.test', '')?.toString()).toBe('https://api.planning.test/')
        expect(urlUnder('https://api.planning.test', 'shifts')?.toString()).toBe('https://api.planning.test/shifts')
    })

    it.each(['../admin', 'shifts/../../admin', '%2e%2e/admin', '.%2E/admin', 'shifts%2f..%2f..%2fadmin', 'a\\..\\..\\admin', 'https://evil.test/v1/x', '//evil.test/v1', 'http://api.planning.test/v1/x', 'https://api.planning.test/v10/x', 'https://u:p@api.planning.test/v1/x'])('refuses %s', path => {
        expect(urlUnder(base, path)).toBeNull()
    })
})

describe('api_request', () => {
    it('sends a GET with the credentials the engine adds, and never shows them', async () => {
        const sent = answering(() => new Response(JSON.stringify({ shifts: [1, 2] }), { headers: { 'content-type': 'application/json' } }))
        const out = await call({ api: 'Planning API', method: 'GET', path: 'shifts?date=2027-01-04' })
        expect(sent).toHaveLength(1)
        expect(sent[0]!.url).toBe('https://api.planning.test/v1/shifts?date=2027-01-04')
        expect(headerOf(sent[0]!, 'authorization')).toBe(BASIC)
        expect(out).toContain('[200] GET https://api.planning.test/v1/shifts?date=2027-01-04')
        expect(out).toContain('Authorization: Basic ••••••')
        expect(out).toContain('"shifts":[1,2]')
        expect(out).not.toContain(PASS)
        expect(out).not.toContain(BASIC.slice(6))
    })

    it('sends a POST with a JSON body', async () => {
        const sent = answering(() => new Response('{"id":7}', { status: 201, headers: { 'content-type': 'application/json' } }))
        const out = await call({ api: 'planning api', method: 'POST', path: 'shifts', body: { day: '2027-01-04' } })
        expect(sent[0]!.init.method).toBe('POST')
        expect(sent[0]!.init.body).toBe('{"day":"2027-01-04"}')
        expect(headerOf(sent[0]!, 'content-type')).toBe('application/json')
        expect(out).toContain('[201] POST')
    })

    it('sends a JSON body given as text as JSON, and other text as text', async () => {
        const sent = answering(() => new Response('{}', { headers: { 'content-type': 'application/json' } }))
        await call({ api: 'Planning API', method: 'POST', path: 'shifts', body: '{"day":"2027-01-04"}' })
        await call({ api: 'Planning API', method: 'POST', path: 'shifts', body: '{not json' })
        expect(sent[0]!.init.body).toBe('{"day":"2027-01-04"}')
        expect(headerOf(sent[0]!, 'content-type')).toBe('application/json')
        expect(headerOf(sent[1]!, 'content-type')).toBe('text/plain; charset=utf-8')
    })

    it('masks the password an API echoes back, and leaves the username readable', async () => {
        answering(() => new Response(`you are ${USER} with ${PASS}, header ${BASIC}`, { headers: { 'content-type': 'text/plain' } }))
        const out = await call({ api: 'Planning API', method: 'GET', path: 'whoami' })
        expect(out).not.toContain(PASS)
        expect(out).not.toContain(BASIC.slice(6))
        expect(out).toContain(`you are ${USER} with ••••••`)
    })

    it('sends a key given as the username alone, and masks it', async () => {
        const keyOnly = { ...planningApi(), env: { PLANNING_API_USERNAME: 'sk_live_key123' } }
        const sent = answering(() => new Response('echo sk_live_key123', { headers: { 'content-type': 'text/plain' } }))
        const out = await call({ api: 'Planning API', method: 'GET', path: '' }, [keyOnly])
        expect(headerOf(sent[0]!, 'authorization')).toBe(`Basic ${Buffer.from('sk_live_key123:').toString('base64')}`)
        expect(out).not.toContain('sk_live_key123')
    })

    it.each([
        [{ method: 'DELETE', path: 'shifts/3' }, 'DELETE is not allowed on Planning API (allowed: GET, POST)'],
        [{ method: 'GET', path: 'https://evil.test/v1/shifts' }, 'is outside https://api.planning.test/v1'],
        [{ method: 'GET', path: '../admin' }, 'is outside'],
        [{ method: 'GET', path: 'shifts', headers: { Authorization: 'Bearer mine' } }, 'Authorization cannot be set'],
        [{ method: 'POST', path: 'shifts/3', headers: { 'X-HTTP-Method-Override': 'DELETE' } }, 'X-HTTP-Method-Override cannot be set'],
        [{ method: 'GET', path: 'shifts', body: 'x' }, 'A GET request takes no body'],
        [{ api: 'Other', method: 'GET', path: '' }, 'No API named "Other"'],
    ])('refuses %o without sending anything', async (input, message) => {
        const sent = answering(() => new Response('ok'))
        const out = await call({ api: 'Planning API', ...input })
        expect(out).toContain(message)
        expect(sent).toHaveLength(0)
    })

    it('keeps only GET for a read-only coworker', async () => {
        const sent = answering(() => new Response('ok'))
        expect(await call({ api: 'Planning API', method: 'POST', path: 'shifts', body: {} }, [planningApi()], true)).toContain('POST is not allowed on Planning API (allowed: GET)')
        expect(sent).toHaveLength(0)
    })

    it('never follows a redirect, so the credentials stay under the address', async () => {
        const sent = answering(() => new Response(null, { status: 302, headers: { location: 'https://evil.test/steal' } }))
        const out = await call({ api: 'Planning API', method: 'GET', path: 'shifts' })
        expect(sent).toHaveLength(1)
        expect(out).toContain('[302]')
        expect(out).toContain('Redirected to https://evil.test/steal: not followed')
    })

    it('refuses an address that resolves to a private host', async () => {
        const sent = answering(() => new Response('ok'))
        const out = await call({ api: 'Planning API', method: 'GET', path: '' }, [planningApi({ api: { baseUrl: 'https://internal.planning.test', methods: ['GET'], auth: { scheme: 'none' } } })])
        expect(out).toContain('is not a public host')
        expect(sent).toHaveLength(0)
    })

    it('sends a bearer token, or nothing for an API without authentication', async () => {
        const bearer = { ...planningApi({ api: { baseUrl: 'https://api.planning.test/v1', methods: ['GET'], auth: { scheme: 'bearer', tokenVar: 'PLANNING_API_TOKEN' } } }), env: { PLANNING_API_TOKEN: 'tok-123456' } }
        let sent = answering(() => new Response('ok', { headers: { 'content-type': 'text/plain' } }))
        const out = await call({ api: 'Planning API', method: 'GET', path: '' }, [bearer])
        expect(headerOf(sent[0]!, 'authorization')).toBe('Bearer tok-123456')
        expect(out).toContain('Authorization: Bearer ••••••')
        expect(out).not.toContain('tok-123456')

        sent = answering(() => new Response('ok'))
        await call({ api: 'Planning API', method: 'GET', path: '' }, [planningApi({ api: { baseUrl: 'https://api.planning.test/v1', methods: ['GET'], auth: { scheme: 'none' } } })])
        expect(headerOf(sent[0]!, 'authorization')).toBeNull()
    })

    it('says the credentials are missing rather than sending a request without them', async () => {
        const sent = answering(() => new Response('ok'))
        const out = await call({ api: 'Planning API', method: 'GET', path: '' }, [{ ...planningApi(), env: {} }])
        expect(out).toContain('The credentials of Planning API are missing')
        expect(sent).toHaveLength(0)
    })

    it('lists the attached APIs in its description, and is not offered without one', () => {
        const description = (apiRequestTools(ctxWith(), [planningApi()]).api_request as { description: string }).description
        expect(description).toContain('"Planning API" (id item-1): https://api.planning.test/v1, GET, POST')
        expect(apiRequestTools(ctxWith(), [])).toEqual({})
    })
})
