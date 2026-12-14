import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-mcp-relist-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { afterAll, beforeAll, describe, expect, it } = await import('vitest')
const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js')
const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js')
const { CallToolRequestSchema, ListToolsRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
const { acquireMcp, closeAllMcp, pooledMcpToolSet } = await import('./mcp-pool.js')
const { probeMcp } = await import('./mcp.js')

type Transport = InstanceType<typeof StreamableHTTPServerTransport>

function mcpServerListing(toolNames: string[]) {
    const server = new McpServer({ name: 'staging', version: '1.0.0' }, { capabilities: { tools: {} } })
    server.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolNames.map(name => ({ name, inputSchema: { type: 'object' as const } })) }))
    server.server.setRequestHandler(CallToolRequestSchema, async request => ({ content: [{ type: 'text' as const, text: `${request.params.name} ran` }] }))
    return server
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<{ http: HttpServer; url: string }> {
    const http = createServer(handler)
    await new Promise<void>(done => http.listen(0, '127.0.0.1', () => done()))
    return { http, url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp` }
}

const spawn = { cwd: '/w', env: {} }
const servers: HttpServer[] = []

afterAll(async () => {
    await closeAllMcp()
    await Promise.all(servers.map(http => new Promise(done => http.close(done))))
})

// A real server over Streamable HTTP whose tool list grows while the engine holds its connection, as
// a customer's staging server did when it shipped three tools mid-conversation (RER-1129).
describe('a tool the server adds while the pool holds its connection', () => {
    const toolNames = ['list_projects']
    let url = ''

    beforeAll(async () => {
        const served = await listen((req, res) => {
            const server = mcpServerListing(toolNames)
            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
            res.on('close', () => void Promise.all([transport.close(), server.close()]).catch(() => {}))
            void server.connect(transport).then(() => transport.handleRequest(req, res))
        })
        servers.push(served.http)
        url = served.url
    })

    it('reaches the next run, as mcp_status already lists it', async () => {
        const server = { name: 'staging', url, args: [], env: {}, headers: {} }
        await acquireMcp('agent', server, spawn)

        toolNames.push('ai_visibility_overview')

        const probe = await probeMcp('agent', server, {}, { spawn })
        const nextRun = await acquireMcp('agent', server, spawn)

        expect(probe.toolNames).toEqual(['list_projects', 'ai_visibility_overview'])
        expect(Object.keys(pooledMcpToolSet(nextRun ? [nextRun] : []))).toEqual(['staging_list_projects', 'staging_ai_visibility_overview'])
    })
})

// A server that keeps sessions forgets them when its deploy restarts it, the very moment it gains its
// new tools: the connection the pool kept answers 404 "Session not found" from then on.
describe('a server restarted on its deploy while the pool holds its session', () => {
    const toolNames = ['list_projects']
    const sessions = new Map<string, Transport>()
    let url = ''

    const restart = async () => {
        await Promise.all([...sessions.values()].map(transport => transport.close()))
        sessions.clear()
    }

    beforeAll(async () => {
        const served = await listen((req, res) => {
            if (req.method === 'GET') return void res.writeHead(405).end()
            const sessionId = req.headers['mcp-session-id']
            if (typeof sessionId === 'string') {
                const transport = sessions.get(sessionId)
                if (!transport) return void res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'Session not found' }, id: null }))
                return void transport.handleRequest(req, res)
            }
            const transport: Transport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, enableJsonResponse: true, onsessioninitialized: id => void sessions.set(id, transport) })
            void mcpServerListing(toolNames)
                .connect(transport)
                .then(() => transport.handleRequest(req, res))
        })
        servers.push(served.http)
        url = served.url
    })

    it('hands the next run a fresh session, with the new tools and calls that answer', async () => {
        const server = { name: 'sessions', url, args: [], env: {}, headers: {} }
        await acquireMcp('agent', server, spawn)

        await restart()
        toolNames.push('ai_visibility_overview')
        const nextRun = await acquireMcp('agent', server, spawn)

        expect(nextRun?.tools.map(t => t.name)).toEqual(['list_projects', 'ai_visibility_overview'])
        expect(await nextRun?.call('ai_visibility_overview', {})).toMatchObject({ content: [{ type: 'text', text: 'ai_visibility_overview ran' }] })
    })
})
