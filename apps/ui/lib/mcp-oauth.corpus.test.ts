import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { discoverAuthServer } from './mcp-oauth'

const dnsMocks = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('node:dns/promises', () => ({ lookup: dnsMocks.lookup }))

beforeEach(() => {
    dnsMocks.lookup.mockImplementation(async () => [{ address: '93.184.216.34', family: 4 }])
})

afterEach(() => {
    vi.unstubAllGlobals()
})

// The server answers its documents, and a 401 with its challenge to any call.
function serving(documents: Record<string, unknown>, challenge?: string) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL, init?: RequestInit) => {
            if (init?.method === 'POST') return new Response('{"error":"unauthorized"}', { status: 401, headers: challenge ? { 'WWW-Authenticate': challenge } : {} })
            const doc = documents[String(input)]
            return doc ? new Response(JSON.stringify(doc), { status: 200 }) : new Response('not found', { status: 404 })
        }),
    )
}

// What real servers publish, read on the servers themselves: one file per server met in a ticket, replayed
// on the policy written at the top of mcp-oauth.ts. A new MCP sign-in ticket adds its server here.
type CorpusEntry = {
    ticket: string
    mcpUrl: string
    challenge?: string
    documents: Record<string, unknown>
    expected: Record<string, unknown> & { error?: string }
}

const CORPUS = join(__dirname, 'mcp-oauth-corpus')
const corpus = readdirSync(CORPUS)
    .filter(file => file.endsWith('.json'))
    .sort()
    .map(file => [file.replace(/\.json$/, ''), JSON.parse(readFileSync(join(CORPUS, file), 'utf8')) as CorpusEntry] as const)

describe('the corpus of real servers', () => {
    it.each(corpus)('%s', async (_name, { mcpUrl, challenge, documents, expected }) => {
        serving(documents, challenge)
        const { error } = expected
        if (error) await expect(discoverAuthServer(mcpUrl)).rejects.toSatisfy((err: Error & { code?: string }) => err.code === error || err.message.includes(error))
        else expect(await discoverAuthServer(mcpUrl)).toEqual(expected)
    })
})

describe('the scopes asked', () => {
    // The case of Mini Course Generator is in the corpus; a server without the refresh grant gains nothing by it.
    it('asks for offline_access only from a server that refreshes', async () => {
        const offering = (grants?: string[]) =>
            serving({
                'https://mcp.acme.com/.well-known/oauth-protected-resource': { authorization_servers: ['https://auth.acme.com'], scopes_supported: ['mcp'] },
                'https://auth.acme.com/.well-known/oauth-authorization-server': { authorization_endpoint: 'https://auth.acme.com/authorize', token_endpoint: 'https://auth.acme.com/token', scopes_supported: ['openid', 'offline_access', 'mcp'], ...(grants ? { grant_types_supported: grants } : {}) },
            })
        offering(['authorization_code'])
        await expect(discoverAuthServer('https://mcp.acme.com')).resolves.toMatchObject({ scopesSupported: ['mcp'] })
        offering()
        await expect(discoverAuthServer('https://mcp.acme.com')).resolves.toMatchObject({ scopesSupported: ['mcp', 'offline_access'] })
    })
})
