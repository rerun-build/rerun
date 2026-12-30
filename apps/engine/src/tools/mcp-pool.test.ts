import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-mcp-pool-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const mcp = vi.hoisted(() => ({
    connects: [] as string[],
    closed: [] as string[],
    calls: [] as Array<{ target: string; name: string; options: unknown }>,
    failing: new Set<string>(),
    failingTimes: new Map<string, number>(),
    hanging: new Set<string>(),
    clients: [] as Array<{ target: string; onclose?: () => void }>,
    callGate: null as Promise<void> | null,
    callError: null as Error | null,
    toolNames: ['search'],
    listed: 0,
    listErrors: [] as Error[],
    refusedBearers: new Set<string>(),
    calledWith: [] as Array<string | undefined>,
}))

const refusal = () => Object.assign(new Error('Streamable HTTP error: Error POSTing to endpoint: invalid token'), { code: 401 })

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
    StdioClientTransport: class {
        constructor(options: { command: string }) {
            Object.assign(this, { target: options.command })
        }
    },
}))
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
    StreamableHTTPClientTransport: class {
        constructor(url: URL, options?: { requestInit?: { headers?: Record<string, string> } }) {
            Object.assign(this, { target: url.href, bearer: options?.requestInit?.headers?.Authorization })
        }
    },
}))
vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
    Client: class {
        target = ''
        bearer?: string
        onclose?: () => void
        async connect(transport: { target: string; bearer?: string }) {
            this.target = transport.target
            this.bearer = transport.bearer
            mcp.connects.push(this.target)
            mcp.clients.push(this)
            if (mcp.hanging.has(this.target)) await new Promise(() => {})
            if (mcp.failing.has(this.target)) throw new Error('ECONNREFUSED')
            const failsLeft = mcp.failingTimes.get(this.target) ?? 0
            if (failsLeft > 0) {
                mcp.failingTimes.set(this.target, failsLeft - 1)
                throw new Error('fetch failed')
            }
            if (mcp.refusedBearers.has(this.bearer ?? 'none')) throw refusal()
        }
        async listTools() {
            mcp.listed++
            const listError = mcp.listErrors.shift()
            if (listError) throw listError
            return { tools: mcp.toolNames.map(name => ({ name, inputSchema: { type: 'object' } })) }
        }
        async request({ method, params }: { method: string; params: { name: string } }, _schema: unknown, options: unknown) {
            if (method === 'tools/list') return this.listTools()
            mcp.calls.push({ target: this.target, name: params.name, options })
            mcp.calledWith.push(this.bearer)
            if (this.bearer && mcp.refusedBearers.has(this.bearer)) throw refusal()
            if (mcp.callGate) await mcp.callGate
            if (mcp.callError) throw mcp.callError
            return { content: [{ type: 'text', text: `${params.name} ran` }] }
        }
        async close() {
            mcp.closed.push(this.target)
            this.onclose?.()
        }
    },
}))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { McpError, ErrorCode } = await import('@modelcontextprotocol/sdk/types.js')
const { MCP_CONNECT_TIMEOUT_MS, MCP_DIAL_RETRY_PAUSES_MS, MCP_IDLE_MS, MCP_TOOL_CALL_OPTIONS, MCP_TOOL_TIMEOUT_MS, acquireMcp, agentMcpSpawn, closeAllMcp, pooledMcpCount, pooledMcpToolSet, releaseAgentMcp } = await import('./mcp-pool.js')
const { closeSystemDb, getSystemDb } = await import('../db/systemDb.js')

type Server = Parameters<typeof acquireMcp>[1]

const spawn = { cwd: '/w', env: { PATH: '/usr/bin' } }
const server = (name: string, overrides: Partial<Server> = {}): Server => ({ name, url: `https://${name}.example/mcp`, args: [], env: {}, headers: {}, ...overrides })
const httpError = (code: number) => Object.assign(new Error(`HTTP ${code}`), { code })
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(async () => {
    await closeAllMcp()
    mcp.connects.length = 0
    mcp.closed.length = 0
    mcp.calls.length = 0
    mcp.clients.length = 0
    mcp.failing.clear()
    mcp.failingTimes.clear()
    mcp.hanging.clear()
    mcp.callGate = null
    mcp.callError = null
    mcp.toolNames = ['search']
    mcp.listed = 0
    mcp.listErrors.length = 0
    mcp.refusedBearers.clear()
    mcp.calledWith.length = 0
    for (const agentId of ['a1', 'a2']) await (await getSystemDb(agentId)).client.execute('DELETE FROM mcp_tools')
})

afterEach(() => {
    vi.useRealTimers()
})

describe('acquireMcp', () => {
    it('keeps one connection per agent and server across runs', async () => {
        const first = await acquireMcp('a1', server('gh'), spawn)
        const second = await acquireMcp('a1', server('gh'), spawn)
        await acquireMcp('a2', server('gh'), spawn)

        expect(mcp.connects).toEqual(['https://gh.example/mcp', 'https://gh.example/mcp'])
        expect(first?.tools.map(t => t.name)).toEqual(['search'])
        expect(await second?.call('search', { q: 'x' }, { timeout: 5 })).toEqual({ content: [{ type: 'text', text: 'search ran' }] })
        expect(mcp.calls).toEqual([{ target: 'https://gh.example/mcp', name: 'search', options: { timeout: 5 } }])
        expect(pooledMcpCount()).toBe(2)
    })

    it('keeps the connection of a coworker between a run a person started and a routine, in any conversation', async () => {
        const agent = { id: 'a1', env: {}, config: { tools: {} } } as unknown as Parameters<typeof agentMcpSpawn>[0]
        await acquireMcp('a1', server('gh'), agentMcpSpawn({ ...agent, runClass: 'interactive', runSessionId: 'session-1' } as typeof agent))
        await acquireMcp('a1', server('gh'), agentMcpSpawn({ ...agent, runClass: 'background', runSessionId: 'session-2' } as typeof agent))
        await settle()

        expect(mcp.connects).toHaveLength(1)
        expect(mcp.closed).toEqual([])
    })

    it('hands the next run the tools a server added while its connection stayed open (RER-1129)', async () => {
        const first = await acquireMcp('a1', server('gh'), spawn)
        mcp.toolNames = ['search', 'ai_visibility']
        const next = await acquireMcp('a1', server('gh'), spawn)

        expect(mcp.connects).toHaveLength(1)
        expect(first?.tools.map(t => t.name)).toEqual(['search'])
        expect(next?.tools.map(t => t.name)).toEqual(['search', 'ai_visibility'])
    })

    it('lists the tools of a new connection once', async () => {
        await acquireMcp('a1', server('gh'), spawn)
        expect(mcp.listed).toBe(1)
    })

    it('dials the server afresh when the kept connection no longer lists its tools', async () => {
        await acquireMcp('a1', server('gh'), spawn)
        mcp.listErrors.push(new Error('Session not found'))
        mcp.toolNames = ['search', 'ai_visibility']
        const next = await acquireMcp('a1', server('gh'), spawn)
        await settle()

        expect(mcp.connects).toHaveLength(2)
        expect(mcp.closed).toEqual(['https://gh.example/mcp'])
        expect(next?.tools.map(t => t.name)).toEqual(['search', 'ai_visibility'])
        expect(pooledMcpCount()).toBe(1)
    })

    it('leaves the server out of the run when the fresh dial cannot list its tools either', async () => {
        await acquireMcp('a1', server('gh'), spawn)
        mcp.listErrors.push(new Error('Session not found'), httpError(403))

        expect(await acquireMcp('a1', server('gh'), spawn)).toBeNull()
        expect(mcp.connects).toHaveLength(2)
    })

    it('dials again the fresh connection of a kept server that missed its dial', async () => {
        await acquireMcp('a1', server('gh'), spawn)
        mcp.listErrors.push(new Error('Session not found'))
        mcp.failingTimes.set('https://gh.example/mcp', 1)
        vi.useFakeTimers()
        const pending = acquireMcp('a1', server('gh'), spawn)
        await vi.advanceTimersByTimeAsync(MCP_DIAL_RETRY_PAUSES_MS[0]!)

        expect((await pending)?.tools.map(t => t.name)).toEqual(['search'])
        expect(mcp.connects).toHaveLength(3)
    })

    it('dials again, and closes the old connection, when the server is dialed differently', async () => {
        await acquireMcp('a1', server('gh', { headers: { Authorization: 'Bearer old' } }), spawn)
        await acquireMcp('a1', server('gh', { headers: { Authorization: 'Bearer new' } }), spawn)
        await settle()

        expect(mcp.connects).toHaveLength(2)
        expect(mcp.closed).toEqual(['https://gh.example/mcp'])
        expect(pooledMcpCount()).toBe(1)
    })

    it('answers null for a server it cannot reach, and tries it again on the next run', async () => {
        vi.useFakeTimers()
        mcp.failing.add('https://down.example/mcp')
        const unreachable = vi.fn()
        const pending = acquireMcp('a1', server('down'), spawn, 'a1', undefined, unreachable)
        await vi.advanceTimersByTimeAsync(MCP_CONNECT_TIMEOUT_MS)
        expect(await pending).toBeNull()
        expect(mcp.connects).toHaveLength(3)
        expect(unreachable).toHaveBeenCalledOnce()
        mcp.failing.clear()
        expect(await acquireMcp('a1', server('down'), spawn)).not.toBeNull()
        expect(mcp.connects).toHaveLength(4)
    })

    // RER-1689: one SYN lost on the way to the server fails the dial in 0.3 s, and the run used to
    // leave the server out for good.
    it('dials again a server that missed its first dial, within the connect budget', async () => {
        vi.useFakeTimers()
        mcp.failingTimes.set('https://cms.example/mcp', 1)
        const pending = acquireMcp('a1', server('cms'), spawn)
        await vi.advanceTimersByTimeAsync(MCP_DIAL_RETRY_PAUSES_MS[0]!)
        const pooled = await pending
        expect(pooled?.tools.map(tool => tool.name)).toEqual(['search'])
        expect(mcp.connects).toHaveLength(2)
        expect(pooledMcpCount()).toBe(1)
    })

    it('never starts again a command that would not start', async () => {
        vi.useFakeTimers()
        mcp.failing.add('npx')
        const pending = acquireMcp('a1', server('local', { url: undefined, command: 'npx' }), spawn)
        await vi.advanceTimersByTimeAsync(MCP_CONNECT_TIMEOUT_MS)
        expect(await pending).toBeNull()
        expect(mcp.connects).toEqual(['npx'])
    })

    it('never dials again a server that answered with an error: it was reached', async () => {
        vi.useFakeTimers()
        mcp.listErrors.push(httpError(503))
        const unreachable = vi.fn()
        const pending = acquireMcp('a1', server('busy'), spawn, 'a1', undefined, unreachable)
        await vi.advanceTimersByTimeAsync(MCP_CONNECT_TIMEOUT_MS)
        expect(await pending).toBeNull()
        expect(mcp.connects).toHaveLength(1)
        expect(unreachable).toHaveBeenCalledOnce()
    })

    it('leaves out a server that does not answer in time, and dials it afresh next time', async () => {
        vi.useFakeTimers()
        mcp.hanging.add('https://slow.example/mcp')
        const pending = acquireMcp('a1', server('slow'), spawn)
        await vi.advanceTimersByTimeAsync(MCP_CONNECT_TIMEOUT_MS)
        expect(await pending).toBeNull()
        expect(mcp.connects).toHaveLength(1)
        expect(pooledMcpCount()).toBe(0)
    })

    // RER-2016: at the top of the hour the hub took longer than the connect budget, and the routine ran
    // without the apps it was written for.
    describe('a server too slow to answer when the run starts', () => {
        const SHEETS = 'https://sheets.example/mcp'

        async function acquireWhileSilent(overrides: Partial<Server> = {}, onUnreachable?: () => void, agentId = 'a1') {
            vi.useFakeTimers()
            const declared = server('sheets', overrides)
            mcp.hanging.add(declared.url ?? declared.command!)
            const pending = acquireMcp(agentId, declared, spawn, 'a1', undefined, onUnreachable)
            await vi.advanceTimersByTimeAsync(MCP_CONNECT_TIMEOUT_MS)
            const pooled = await pending
            vi.useRealTimers()
            mcp.hanging.clear()
            return pooled
        }

        it('comes with the tools it listed last, after a restart of the engine too, and is dialed by the first call', async () => {
            mcp.toolNames = ['GOOGLESHEETS_BATCH_GET']
            await acquireMcp('a1', server('sheets'), spawn)
            await closeAllMcp()
            closeSystemDb('a1')

            const unreachable = vi.fn()
            const pooled = await acquireWhileSilent({}, unreachable)
            expect(pooled?.tools.map(tool => tool.name)).toEqual(['GOOGLESHEETS_BATCH_GET'])
            expect(unreachable).not.toHaveBeenCalled()
            expect(await pooled!.call('GOOGLESHEETS_BATCH_GET', {})).toEqual({ content: [{ type: 'text', text: 'GOOGLESHEETS_BATCH_GET ran' }] })
            expect(mcp.connects).toEqual([SHEETS, SHEETS, SHEETS])
        })

        it('keeps its tools across a new key, and follows the list when it changes', async () => {
            await acquireMcp('a1', server('sheets', { headers: { 'x-rerun-key': 'old' } }), spawn)
            mcp.toolNames = ['search', 'append']
            await acquireMcp('a1', server('sheets', { headers: { 'x-rerun-key': 'old' } }), spawn)
            await closeAllMcp()

            const pooled = await acquireWhileSilent({ headers: { 'x-rerun-key': 'new' } })
            expect(pooled?.tools.map(tool => tool.name)).toEqual(['search', 'append'])
        })

        it('says why when it still does not answer the call', async () => {
            await acquireMcp('a1', server('sheets'), spawn)
            await closeAllMcp()
            const pooled = await acquireWhileSilent()
            mcp.failing.add(SHEETS)
            await expect(pooled!.call('search', {})).rejects.toThrow('server "sheets" unreachable: ECONNREFUSED')
        })

        it('is left out when it never listed its tools, or listed them at another address', async () => {
            const unreachable = vi.fn()
            expect(await acquireWhileSilent({}, unreachable)).toBeNull()
            await acquireMcp('a1', server('sheets'), spawn)
            await closeAllMcp()
            expect(await acquireWhileSilent({ url: 'https://moved.example/mcp' }, unreachable)).toBeNull()
            expect(unreachable).toHaveBeenCalledTimes(2)
        })

        it('is left out when it refused the run, whatever it listed before', async () => {
            await acquireMcp('a1', server('sheets'), spawn)
            await closeAllMcp()
            mcp.listErrors.push(httpError(403))
            const unreachable = vi.fn()
            expect(await acquireMcp('a1', server('sheets'), spawn, 'a1', undefined, unreachable)).toBeNull()
            expect(unreachable).not.toHaveBeenCalled()
        })

        it('comes with the tools it listed last when a proxy answers in its place that it is down', async () => {
            await acquireMcp('a1', server('sheets'), spawn)
            await closeAllMcp()
            mcp.listErrors.push(httpError(502))
            const unreachable = vi.fn()
            const pooled = await acquireMcp('a1', server('sheets'), spawn, 'a1', undefined, unreachable)
            expect(pooled?.tools.map(tool => tool.name)).toEqual(['search'])
            expect(unreachable).not.toHaveBeenCalled()
        })

        it('shares its tools between a coworker and its delegates, whose own database goes away with them', async () => {
            await acquireMcp('a1', server('sheets'), spawn)
            await closeAllMcp()
            expect((await acquireWhileSilent({}, undefined, 'a2'))?.tools.map(tool => tool.name)).toEqual(['search'])

            mcp.toolNames = ['search', 'append']
            await acquireMcp('a2', server('sheets'), spawn, 'a1')
            await closeAllMcp()
            expect((await acquireWhileSilent())?.tools.map(tool => tool.name)).toEqual(['search', 'append'])
        })

        it('is left out when the last list it gave was empty', async () => {
            mcp.toolNames = []
            await acquireMcp('a1', server('sheets'), spawn)
            await closeAllMcp()
            const unreachable = vi.fn()
            expect(await acquireWhileSilent({}, unreachable)).toBeNull()
            expect(unreachable).toHaveBeenCalledOnce()
        })

        it('never remembers the tools of a command', async () => {
            const command = { url: undefined, command: 'npx' }
            await acquireMcp('a1', server('sheets', command), spawn)
            await closeAllMcp()
            expect(await acquireWhileSilent(command)).toBeNull()
        })
    })

    it('closes a connection left unused for the idle spell', async () => {
        vi.useFakeTimers()
        await acquireMcp('a1', server('gh'), spawn)
        await vi.advanceTimersByTimeAsync(MCP_IDLE_MS - 1)
        expect(mcp.closed).toEqual([])
        await vi.advanceTimersByTimeAsync(1)
        expect(mcp.closed).toEqual(['https://gh.example/mcp'])
        expect(pooledMcpCount()).toBe(0)
    })

    it('keeps a connection open while a call is still out, and closes it once idle after', async () => {
        vi.useFakeTimers()
        let answer!: () => void
        mcp.callGate = new Promise(resolve => (answer = resolve))
        const pooled = await acquireMcp('a1', server('gh'), spawn)
        const call = pooled!.call('search', {})
        await vi.advanceTimersByTimeAsync(MCP_IDLE_MS * 2)
        expect(mcp.closed).toEqual([])

        answer()
        await call
        await vi.advanceTimersByTimeAsync(MCP_IDLE_MS)
        expect(mcp.closed).toEqual(['https://gh.example/mcp'])
    })

    it('forgets a connection the server closed, and dials it again', async () => {
        await acquireMcp('a1', server('gh'), spawn)
        mcp.clients[0]!.onclose?.()
        expect(pooledMcpCount()).toBe(0)
        await acquireMcp('a1', server('gh'), spawn)
        expect(mcp.connects).toHaveLength(2)
    })

    // A run can go longer than the idle spell between two MCP calls: the handle it holds must not
    // be stuck on the client the pool closed meanwhile.
    it('dials again on a call made after the idle spell closed the connection', async () => {
        vi.useFakeTimers()
        const pooled = await acquireMcp('a1', server('gh'), spawn)
        await vi.advanceTimersByTimeAsync(MCP_IDLE_MS)
        expect(mcp.closed).toEqual(['https://gh.example/mcp'])
        expect(pooledMcpCount()).toBe(0)

        expect(await pooled!.call('search', {})).toEqual({ content: [{ type: 'text', text: 'search ran' }] })
        expect(mcp.connects).toHaveLength(2)
        expect(mcp.calls.map(c => c.target)).toEqual(['https://gh.example/mcp'])
        expect(pooledMcpCount()).toBe(1)
    })

    it('answers a call on a connection the server closed from a fresh one', async () => {
        const pooled = await acquireMcp('a1', server('gh'), spawn)
        mcp.clients[0]!.onclose?.()
        expect(await pooled!.call('search', {})).toEqual({ content: [{ type: 'text', text: 'search ran' }] })
        expect(mcp.connects).toHaveLength(2)
        expect(mcp.calls).toHaveLength(1)
    })

    it('fails a call when the server cannot be reached again', async () => {
        const pooled = await acquireMcp('a1', server('gh'), spawn)
        mcp.clients[0]!.onclose?.()
        mcp.failing.add('https://gh.example/mcp')
        await expect(pooled!.call('search', {})).rejects.toThrow('server "gh" unreachable: ECONNREFUSED')
        expect(mcp.calls).toHaveLength(0)
    })
})

// A run can outlive the OAuth token it started with (RER-1131): every call asks for the bearer of
// the moment, and one the server turns down is refreshed once and the call made again.
describe('acquireMcp with an OAuth bearer', () => {
    const oauth = () => server('crm')
    const STEP = 'call request_mcp_sign_in with its name and end your turn'
    const bearerOf = (token: () => string) => ({ token: async () => token(), signInStep: STEP })
    const bearerFrom = (tokens: string[]) => {
        const asked: Array<string | undefined> = []
        const token = vi.fn(async (refused?: string) => {
            asked.push(refused)
            return refused ? (tokens[tokens.indexOf(refused) + 1] ?? refused) : tokens[0]!
        })
        return { bearer: { token, signInStep: STEP }, asked }
    }

    it('never dials again a server that refused the sign-in: it is a sign-in to make, not a lost packet', async () => {
        vi.useFakeTimers()
        mcp.refusedBearers.add('Bearer only')
        const unreachable = vi.fn()
        const pending = acquireMcp(
            'a1',
            oauth(),
            spawn,
            'a1',
            bearerOf(() => 'only'),
            unreachable
        )
        await vi.advanceTimersByTimeAsync(MCP_CONNECT_TIMEOUT_MS)
        expect(await pending).toBeNull()
        expect(mcp.connects).toHaveLength(1)
        expect(unreachable).not.toHaveBeenCalled()
    })

    it('dials with the bearer of the moment, and reconnects once it changed', async () => {
        let current = 'first'
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearerOf(() => current))
        current = 'second'
        await pooled!.call('search', {})
        await settle()
        expect(mcp.calledWith).toEqual(['Bearer second'])
        expect(mcp.connects).toHaveLength(2)
        expect(mcp.closed).toEqual(['https://crm.example/mcp'])
    })

    it('keeps the connection while the bearer stays the same', async () => {
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearerOf(() => 'same'))
        await pooled!.call('search', {})
        await pooled!.call('search', {})
        expect(mcp.connects).toHaveLength(1)
        expect(mcp.calledWith).toEqual(['Bearer same', 'Bearer same'])
    })

    it('refreshes a bearer refused on a tool call and makes the call once more', async () => {
        const { bearer, asked } = bearerFrom(['old', 'new'])
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearer)
        mcp.refusedBearers.add('Bearer old')
        expect(await pooled!.call('search', {})).toEqual({ content: [{ type: 'text', text: 'search ran' }] })
        expect(mcp.calledWith).toEqual(['Bearer old', 'Bearer new'])
        expect(asked).toContain('old')
    })

    it('refreshes a bearer refused at the handshake of a connection dialed again', async () => {
        const { bearer } = bearerFrom(['old', 'new'])
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearer)
        mcp.clients[0]!.onclose?.()
        mcp.refusedBearers.add('Bearer old')
        expect(await pooled!.call('search', {})).toEqual({ content: [{ type: 'text', text: 'search ran' }] })
        expect(mcp.calledWith).toEqual(['Bearer new'])
    })

    it('says the sign-in was turned down, never an unreachable server, when the refreshed bearer is refused too', async () => {
        const { bearer } = bearerFrom(['old', 'new'])
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearer)
        mcp.refusedBearers.add('Bearer old').add('Bearer new')
        const error = await pooled!.call('search', {}).then(() => null, (e: Error) => e.message)
        expect(error).toContain('crm refused the sign-in it was called with (HTTP 401)')
        expect(error).not.toContain('unreachable')
        expect(mcp.calledWith).toEqual(['Bearer old'])
    })

    it('tells how this server is signed in again, never the Vault for a server of its own', async () => {
        const { bearer } = bearerFrom(['old'])
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearer)
        mcp.refusedBearers.add('Bearer old')
        const error = await pooled!.call('search', {}).then(() => null, (e: Error) => e.message)
        expect(error).toContain(STEP)
        expect(error).not.toContain('Vault')
    })

    it("leaves a handshake refused without a token in the server's own words", async () => {
        const pooled = await acquireMcp('a1', server('bare'), spawn)
        mcp.clients[0]!.onclose?.()
        mcp.refusedBearers.add('none')
        const error = await pooled!.call('search', {}).then(() => null, (e: Error) => e.message)
        expect(error).toContain('Error POSTing to endpoint: invalid token')
        expect(error).not.toContain('refused the sign-in')
    })

    it('lets a call out on the old bearer answer before closing its connection', async () => {
        let current = 'first'
        let answer!: () => void
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearerOf(() => current))
        mcp.callGate = new Promise(resolve => (answer = resolve))
        const long = pooled!.call('search', {})
        await vi.waitFor(() => expect(mcp.calls).toHaveLength(1))
        mcp.callGate = null
        current = 'second'
        await pooled!.call('search', {})
        expect(mcp.closed).toEqual([])

        answer()
        expect(await long).toEqual({ content: [{ type: 'text', text: 'search ran' }] })
        await settle()
        expect(mcp.calledWith).toEqual(['Bearer first', 'Bearer second'])
        expect(mcp.closed).toEqual(['https://crm.example/mcp'])
    })

    it('makes a refused call once more at most', async () => {
        const { bearer } = bearerFrom(['old', 'new'])
        const pooled = await acquireMcp('a1', oauth(), spawn, 'a1', bearer)
        mcp.refusedBearers.add('Bearer old')
        mcp.callError = refusal()
        await expect(pooled!.call('search', {})).rejects.toThrow('refused the sign-in')
        expect(mcp.calls).toHaveLength(2)
    })

    it("leaves the refusal of a server dialed without a token in the server's own words", async () => {
        const pooled = await acquireMcp('a1', server('bare'), spawn)
        mcp.callError = refusal()
        await expect(pooled!.call('search', {})).rejects.toThrow('Error POSTing to endpoint: invalid token')
        expect(mcp.calls).toHaveLength(1)
    })
})

describe('closeAllMcp', () => {
    it('resolves once every connection is closed', async () => {
        await acquireMcp('a1', server('gh'), spawn)
        await acquireMcp('a2', server('linear'), spawn)
        await closeAllMcp()
        expect(mcp.closed.sort()).toEqual(['https://gh.example/mcp', 'https://linear.example/mcp'])
        expect(pooledMcpCount()).toBe(0)
    })
})

describe('releaseAgentMcp', () => {
    // RER-243: the drop only stops the wait here, so the model is told to check before it calls again,
    // rather than run a second actor or send a second email.
    it('tells the model a call it gave up on may still be carried out', async () => {
        const pooled = await acquireMcp('a1', server('apify'), spawn)
        mcp.callError = new McpError(ErrorCode.RequestTimeout, 'Request timed out', { timeout: MCP_TOOL_TIMEOUT_MS })
        await expect(pooled!.call('call-actor', {}, MCP_TOOL_CALL_OPTIONS)).rejects.toThrow(
            'apify gave no answer and no progress for 60 s, so the call was dropped here, but the server may still be carrying it out: check whether it took effect before calling it again.'
        )
    })

    it("leaves the error of a call its run cancelled as it is", async () => {
        const pooled = await acquireMcp('a1', server('apify'), spawn)
        const cancelled = new McpError(ErrorCode.RequestTimeout, 'run cancelled')
        mcp.callError = cancelled
        await expect(pooled!.call('call-actor', {}, { ...MCP_TOOL_CALL_OPTIONS, signal: AbortSignal.abort('run cancelled') })).rejects.toBe(cancelled)
    })

    it("closes the agent's connections, sparing the servers it still declares and other agents", async () => {
        await acquireMcp('a1', server('gh'), spawn)
        await acquireMcp('a1', server('linear'), spawn)
        await acquireMcp('a2', server('gh'), spawn)

        releaseAgentMcp('a1', ['linear'])
        await settle()
        expect(mcp.closed).toEqual(['https://gh.example/mcp'])
        expect(pooledMcpCount()).toBe(2)

        releaseAgentMcp('a1')
        await settle()
        expect(mcp.closed).toEqual(['https://gh.example/mcp', 'https://linear.example/mcp'])
        expect(pooledMcpCount()).toBe(1)
    })
})

describe('pooledMcpToolSet', () => {
    it('gives a call to the server the same wait as the CLI relay does', async () => {
        const options: unknown[] = []
        const tools = pooledMcpToolSet([{ agentId: 'a1', name: 'apify', tools: [{ name: 'call-actor', inputSchema: { type: 'object' } }], call: async (_name, _args, opts) => (options.push(opts), { content: [] }) }])
        await tools['apify_call-actor']!.execute!({}, { toolCallId: 't1', messages: [] })
        expect(options).toEqual([MCP_TOOL_CALL_OPTIONS])
        expect(MCP_TOOL_CALL_OPTIONS).toMatchObject({ timeout: MCP_TOOL_TIMEOUT_MS, resetTimeoutOnProgress: true, maxTotalTimeout: 60 * 60 * 1000 })
    })
})
