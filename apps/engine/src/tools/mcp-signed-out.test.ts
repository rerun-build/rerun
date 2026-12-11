import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-mcp-signed-out-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { afterAll, beforeAll, describe, expect, it } = await import('vitest')
const { createServer: createHttpServer } = await import('node:http')
const { createServer } = await import('../http/server.js')
const { getAgent, unloadAgent } = await import('../agents/registry.js')
const { closeAllMcp, pooledMcpServers } = await import('./mcp-pool.js')
const { saveToken } = await import('./mcp-auth.js')
const { migrate } = await import('../db/migrate.js')

type Server = import('node:http').Server

const app = createServer()
const send = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

// Google's Gemini Notebook server (RER-1038): the handshake and the list of tools answer anyone, and
// only a tool call checks the caller, with a 401 whose body reads as a tool error.
let callsOpen = false
let mcp: Server
let mcpUrl: string
beforeAll(async () => {
    await migrate()
    mcp = createHttpServer((req, res) => {
        let raw = ''
        req.on('data', chunk => (raw += chunk))
        req.on('end', () => {
            if (req.method === 'GET') return void res.writeHead(405).end()
            const message = JSON.parse(raw || '{}') as { id?: number; method?: string }
            const reply = (result: unknown, status = 200, headers: Record<string, string> = {}) => {
                res.writeHead(status, { 'content-type': 'application/json', ...headers })
                res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }))
            }
            if (message.method === 'initialize') return reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'StatelessServer', version: 'ESF' } })
            if (message.method === 'notifications/initialized') return void res.writeHead(202).end()
            if (message.method === 'tools/list') return reply({ tools: ['list_notebooks', 'list_sources'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })) })
            if (callsOpen) return reply({ content: [{ type: 'text', text: 'two sources' }] })
            reply({ content: [{ type: 'text', text: 'Request is missing required authentication credential.' }], isError: true }, 401, {
                'www-authenticate': `Bearer resource_metadata="${mcpUrl}/.well-known/oauth-protected-resource/list_sources"`,
            })
        })
    })
    await new Promise<void>(done => mcp.listen(0, '127.0.0.1', done))
    mcpUrl = `http://127.0.0.1:${(mcp.address() as import('node:net').AddressInfo).port}`
})
afterAll(async () => {
    await closeAllMcp()
    mcp.close()
})

// The refusal is kept by address, so each case dials its own.
let cases = 0
const freshAddress = () => `${mcpUrl}/mcp-${++cases}`

async function newCoworker(): Promise<string> {
    const agent = await send('POST', '/agents', { config: { name: 'Notebook curator' } })
    return ((await agent.json()) as { id: string }).id
}

async function setNotebook(agentId: string, server: Record<string, unknown>): Promise<void> {
    expect((await send('PATCH', `/agents/${agentId}/mcp-servers`, { upsert: [{ name: 'notebook', transport: 'http', ...server }] })).status).toBe(200)
}

async function coworkerWith(server: Record<string, unknown>): Promise<string> {
    const agentId = await newCoworker()
    await setNotebook(agentId, { url: freshAddress(), ...server })
    return agentId
}

async function callListSources(agentId: string): Promise<string> {
    unloadAgent(agentId)
    const [server] = await pooledMcpServers(await getAgent(agentId))
    return server.call('list_sources', {}).then(
        result => JSON.stringify(result.content),
        (error: Error) => error.message
    )
}

async function status(agentId: string): Promise<string> {
    return notebookStatus(await send('GET', `/agents/${agentId}/mcp-servers/status`))
}

async function notebookStatus(res: Response): Promise<string> {
    const { servers } = (await res.json()) as { servers: Array<{ name: string; status: string }> }
    return servers.find(server => server.name === 'notebook')!.status
}

describe('a server that opens its handshake to anyone and refuses the tool calls made without a sign-in', () => {
    it('is connected until a call is refused, then asks for a sign-in', async () => {
        callsOpen = false
        const agentId = await coworkerWith({})
        expect(await status(agentId)).toBe('connected')
        expect(await callListSources(agentId)).toContain('missing required authentication credential')
        expect(await status(agentId)).toBe('needs_auth')
    })

    it('is connected again once a sign-in gave it a token', async () => {
        callsOpen = false
        const agentId = await coworkerWith({})
        await callListSources(agentId)
        await saveToken(agentId, 'notebook', { accessToken: 'signed-in', obtainedAt: Date.now() })
        expect(await status(agentId)).toBe('connected')
    })

    it('is connected again once a call goes through', async () => {
        callsOpen = false
        const agentId = await coworkerWith({})
        await callListSources(agentId)
        expect(await status(agentId)).toBe('needs_auth')
        callsOpen = true
        expect(await callListSources(agentId)).toContain('two sources')
        expect(await status(agentId)).toBe('connected')
    })

    it('never asks for a sign-in on a server dialed with a key the user gave', async () => {
        callsOpen = false
        const agentId = await coworkerWith({ headers: { 'x-api-key': 'a key the user gave' } })
        await callListSources(agentId)
        expect(await status(agentId)).toBe('connected')
    })

    it('asks for a sign-in again once its address changes', async () => {
        callsOpen = false
        const agentId = await coworkerWith({})
        await callListSources(agentId)
        expect(await status(agentId)).toBe('needs_auth')
        await setNotebook(agentId, { url: freshAddress() })
        expect(await status(agentId)).toBe('connected')
    })

    it('asks the Vault for a sign-in when any coworker holding the entry was refused', async () => {
        callsOpen = false
        const [first, second] = [await newCoworker(), await newCoworker()]
        const created = await send('POST', '/vault', { kind: 'mcp', name: 'Gemini Notebook', mcpServers: [{ name: 'notebook', transport: 'http', url: freshAddress() }], agentIds: [first, second] })
        expect(created.status).toBe(201)
        const itemId = ((await created.json()) as { id: string }).id
        expect(await notebookStatus(await send('GET', `/vault/${itemId}/mcp-servers/status`))).toBe('connected')
        expect(await callListSources(second)).toContain('missing required authentication credential')
        expect(await notebookStatus(await send('GET', `/vault/${itemId}/mcp-servers/status`))).toBe('needs_auth')
        expect(await status(first)).toBe('needs_auth')
    })
})
