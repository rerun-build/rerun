import { mkdtempSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-mcp-oauth-expiry-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { afterAll, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js')
const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js')
const { saveToken } = await import('./mcp-auth.js')
const { prepareMcpServer } = await import('./mcp.js')
const { acquireMcp, mcpBearerFor, closeAllMcp, releaseAgentMcp } = await import('./mcp-pool.js')

// A server signing in like the one of RER-1131: tokens that expire, a refresh token that rotates and is
// refused once used, and a 401 for any bearer it no longer holds.
const TOKEN_LIFE_MS = 120_000
const AGENT = 'agent-oauth-expiry'
const issued = new Map<string, number>()
const refreshTokens = new Set<string>()
const refreshes: string[] = []
let tokenEndpointRefuses = false
let n = 0

function issue() {
    n++
    issued.set(`at-${n}`, Date.now() + TOKEN_LIFE_MS)
    refreshTokens.add(`rt-${n}`)
    return { access_token: `at-${n}`, refresh_token: `rt-${n}`, expires_in: TOKEN_LIFE_MS / 1000 }
}

async function readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks).toString()
}

const send = (res: ServerResponse, status: number, body: unknown) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))

async function handle(req: IncomingMessage, res: ServerResponse) {
    if (req.url === '/token') {
        const refreshToken = new URLSearchParams(await readBody(req)).get('refresh_token') ?? ''
        if (tokenEndpointRefuses || !refreshTokens.delete(refreshToken)) {
            refreshes.push(`${refreshToken} refused`)
            return send(res, 400, { error: 'invalid_grant' })
        }
        refreshes.push(refreshToken)
        return send(res, 200, issue())
    }
    const bearer = req.headers.authorization?.replace(/^Bearer /, '') ?? ''
    if ((issued.get(bearer) ?? 0) < Date.now()) return send(res, 401, { jsonrpc: '2.0', error: { code: -32001, message: 'The access token is invalid, expired or revoked.' }, id: null })
    const server = new McpServer({ name: 'expiring', version: '1.0.0' })
    server.tool('read', async () => ({ content: [{ type: 'text', text: 'data' }] }))
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => void transport.close())
    await server.connect(transport)
    await transport.handleRequest(req, res)
}

const http = createServer((req, res) => void handle(req, res))
let base = ''
const spawn = { cwd: tmpdir(), env: {} }
const agent = { id: AGENT, config: { selfImprovement: { enabled: true, allowToolInstall: true } } } as Parameters<typeof mcpBearerFor>[0]
const declared = () => ({ name: 'expiring', url: `${base}/mcp`, args: [], env: {}, headers: {} })

// A run as the engine starts one: the server prepared once, then held for the run's whole length.
async function startRun() {
    const server = declared()
    const pooled = await acquireMcp(AGENT, await prepareMcpServer(AGENT, server, {}), spawn, AGENT, mcpBearerFor(agent, server))
    if (!pooled) throw new Error('the run could not reach the server')
    return pooled
}

const read = (run: Awaited<ReturnType<typeof startRun>>) => run.call('read', {}).then(result => result.content)
const DATA = [{ type: 'text', text: 'data' }]

beforeAll(async () => {
    await new Promise<void>(done => http.listen(0, '127.0.0.1', () => done()))
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
})

afterAll(async () => {
    await closeAllMcp()
    http.close()
})

beforeEach(async () => {
    await closeAllMcp()
    issued.clear()
    refreshTokens.clear()
    refreshes.length = 0
    tokenEndpointRefuses = false
    n = 0
    const token = issue()
    await saveToken(AGENT, 'expiring', { accessToken: token.access_token, refreshToken: token.refresh_token, expiresAt: Date.now() + TOKEN_LIFE_MS, tokenEndpoint: `${base}/token`, obtainedAt: Date.now() })
})

async function expireTheToken() {
    const stored = [...issued.keys()].at(-1)!
    issued.set(stored, Date.now() - 1)
    await saveToken(AGENT, 'expiring', { accessToken: stored, refreshToken: [...refreshTokens].at(-1), expiresAt: Date.now() - 1, tokenEndpoint: `${base}/token`, obtainedAt: Date.now() })
}

describe('a run that outlives the OAuth token of its MCP server (RER-1131)', () => {
    it('refreshes before the next call on the connection it holds', async () => {
        const run = await startRun()
        expect(await read(run)).toEqual(DATA)
        await expireTheToken()
        expect(await read(run)).toEqual(DATA)
        expect(refreshes).toEqual(['rt-1'])
    })

    it('dials again with a fresh token once the idle spell closed its connection', async () => {
        const run = await startRun()
        expect(await read(run)).toEqual(DATA)
        await expireTheToken()
        releaseAgentMcp(AGENT)
        expect(await read(run)).toEqual(DATA)
        expect(refreshes).toEqual(['rt-1'])
    })

    it('refreshes once for two runs holding the same server, without reusing a rotated refresh token', async () => {
        const [first, second] = await Promise.all([startRun(), startRun()])
        await expireTheToken()
        expect(await Promise.all([read(first), read(second)])).toEqual([DATA, DATA])
        expect(refreshes).toEqual(['rt-1'])
    })

    it('refreshes a token the server revoked before its expiry, and makes the call once more', async () => {
        const run = await startRun()
        issued.set('at-1', Date.now() - 1)
        expect(await read(run)).toEqual(DATA)
        expect(refreshes).toEqual(['rt-1'])
    })

    it('says a sign-in was turned down, never an unreachable server, when the refresh is refused', async () => {
        const run = await startRun()
        tokenEndpointRefuses = true
        await expireTheToken()
        const error = await run.call('read', {}).then(() => null, (e: Error) => e.message)
        expect(error).toContain('refused the sign-in it was called with (HTTP 401)')
        expect(error).not.toContain('unreachable')
        expect(refreshes.length).toBeLessThanOrEqual(2)
        expect(refreshes.every(attempt => attempt === 'rt-1 refused')).toBe(true)
    })
})
