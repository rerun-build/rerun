import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import type { ToolSet } from 'ai'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { DEFAULT_REQUEST_TIMEOUT_MSEC, type RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { LoadedAgent, McpServer } from '../agents/types.js'
import { agentProcessEnv } from '../agents/process-env.js'
import { agentMcpServers, recordMissingScopes } from '../vault/runtime.js'
import { childProcessEnv } from '../lib/child-env.js'
import { logger } from '../lib/logger.js'
import { callMcpTool, clearRefusedCall, listAllTools, mcpToolSet, noteRefusedCall, openMcpClient, prepareMcpServer, resolveTransport, type McpCallResult, type McpSpawn, type McpTool } from './mcp.js'

// A CLI provider starts a new process for every message, and that process used to connect to every
// MCP server of the agent before calling the model: up to several seconds per message. The engine
// keeps the connections instead, so only the first message after a quiet spell pays for them.
export const MCP_IDLE_MS = 10 * 60 * 1000
// A server that has not answered by then is left out of this run rather than holding it up. Its
// attempt is dropped too, so the next run dials it afresh instead of waiting on the same one.
export const MCP_CONNECT_TIMEOUT_MS = 20_000
// How long a call waits on someone else's server without a word from it, whichever provider made it.
// A server that stalls (Apify's call-actor did, RER-243) then hands the model an error it can act on
// within the minute, rather than holding the whole run, the chat on "Thinking…", for an hour.
export const MCP_TOOL_TIMEOUT_MS = DEFAULT_REQUEST_TIMEOUT_MSEC
// A server that keeps reporting progress is still working, and is waited on up to the hour the CLI
// gives any tool.
export const MCP_TOOL_MAX_MS = 60 * 60 * 1000
// The SDK only asks the server for progress (a `progressToken`) when the call has an `onprogress`.
export const MCP_TOOL_CALL_OPTIONS: RequestOptions = { timeout: MCP_TOOL_TIMEOUT_MS, resetTimeoutOnProgress: true, maxTotalTimeout: MCP_TOOL_MAX_MS, onprogress: () => {} }

// The SDK files a run's cancellation under the same code: only a real timeout is reworded. The server
// heard of the drop at most, so the work may well go on there.
function droppedCall(server: string, error: unknown, options?: RequestOptions): unknown {
    if (!(error instanceof McpError) || error.code !== ErrorCode.RequestTimeout || options?.signal?.aborted) return error
    const silence = Math.round((options?.timeout ?? DEFAULT_REQUEST_TIMEOUT_MSEC) / 1000)
    return new Error(`${server} gave no answer and no progress for ${silence} s, so the call was dropped here, but the server may still be carrying it out: check whether it took effect before calling it again.`)
}

// Told as it is, the 403 reads as a dead end: the coworker is sent to the one place that can grant it,
// once the Vault holds the scopes for the next sign-in. Any other server keeps the error it gave.
async function deniedCall(server: string, error: unknown, denied: Denied | undefined): Promise<Error | null> {
    if ((error as { code?: unknown }).code !== 403 || !denied || !(await denied.recorded)) return null
    return new Error(
        `${server} refused this call: it needs the ${denied.scopes.join(', ')} permission, which its sign-in did not grant. Ask the user to reconnect it from the Vault (workspace menu, Vault), which now asks for that permission too; you cannot sign it in yourself.`
    )
}

type CallResult = McpCallResult
type Session = { client: Client; tools: McpTool[] }
type Entry = { fingerprint: string; opening: Promise<Session>; inFlight: number; timer?: NodeJS.Timeout }

// The scopes a server said one call lacked. The challenge is read in the fetch of that call's own
// request, so it reaches the call that made it even when several are out on one connection.
type Denied = { scopes: string[]; recorded: Promise<boolean> }
type CallSlot = { denied?: Denied }
const callSlots = new AsyncLocalStorage<CallSlot>()

export type PooledMcp = {
    agentId: string
    name: string
    tools: McpTool[]
    call: (name: string, args: Record<string, unknown>, options?: RequestOptions) => Promise<CallResult>
}

const entries = new Map<string, Entry>()

const keyOf = (agentId: string, name: string) => `${agentId}\u0000${name}`

// Anything that changes how the server is dialed: a refreshed OAuth bearer, an edited command, a
// new agent key. The connection opened with the old values is dropped for a new one.
function fingerprintOf(server: McpServer, spawn: McpSpawn): string {
    const dialed = [resolveTransport(server), server.command, server.args, server.env, server.url, server.headers, spawn.cwd, spawn.env, server.runsOn]
    return createHash('sha256').update(JSON.stringify(dialed)).digest('hex')
}

function drop(key: string, entry: Entry): Promise<void> {
    if (entries.get(key) !== entry) return Promise.resolve()
    entries.delete(key)
    clearTimeout(entry.timer)
    return entry.opening.then(({ client }) => client.close()).catch(() => {})
}

// The idle clock only runs while no call is out: a tool that takes longer than the idle spell keeps
// its connection until it answers.
function arm(key: string, entry: Entry): void {
    clearTimeout(entry.timer)
    entry.timer = setTimeout(() => {
        if (entry.inFlight > 0) return arm(key, entry)
        logger.debug({ server: key.split('\u0000')[1] }, 'mcp: idle connection closed')
        drop(key, entry)
    }, MCP_IDLE_MS)
    entry.timer.unref()
}

function entryFor(agentId: string, server: McpServer, spawn: McpSpawn, vaultOwnerId: string): { key: string; entry: Entry; reused: boolean } {
    const key = keyOf(agentId, server.name)
    const fingerprint = fingerprintOf(server, spawn)
    const current = entries.get(key)
    if (current?.fingerprint === fingerprint) return { key, entry: current, reused: true }
    if (current) drop(key, current)
    const onInsufficientScope = (scopes: string[]) => {
        const recorded = recordMissingScopes(vaultOwnerId, server.name, scopes)
        const slot = callSlots.getStore()
        if (slot) slot.denied = { scopes, recorded }
    }
    // Only a tool call's own 401 counts: the handshake and the SDK's listening GET run outside a slot.
    const onUnauthorized = () => {
        if (callSlots.getStore()) noteRefusedCall(server)
    }
    const entry: Entry = { fingerprint, opening: openMcpClient(server, spawn, { onInsufficientScope, onUnauthorized }), inFlight: 0 }
    entries.set(key, entry)
    entry.opening.then(
        ({ client }) => {
            client.onclose = () => drop(key, entry)
        },
        () => drop(key, entry)
    )
    return { key, entry, reused: false }
}

type Live = { key: string; entry: Entry; session: Session; reused: boolean }

// The connection the agent already has to this server, or a new one. A server that cannot be reached
// answers null and is tried again on the next call, never kept as failed.
async function connect(agentId: string, server: McpServer, spawn: McpSpawn, vaultOwnerId: string): Promise<Live | null> {
    const { key, entry, reused } = entryFor(agentId, server, spawn, vaultOwnerId)
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${MCP_CONNECT_TIMEOUT_MS / 1000}s`)), MCP_CONNECT_TIMEOUT_MS)
    })
    try {
        const session = await Promise.race([entry.opening, deadline])
        arm(key, entry)
        return { key, entry, session, reused }
    } catch (e) {
        drop(key, entry)
        logger.warn({ server: server.name, transport: resolveTransport(server), err: (e as Error).message }, 'mcp connect failed')
        return null
    } finally {
        clearTimeout(timer)
    }
}

// A connection kept from an earlier run lists its tools again: a server may have added some since,
// which `mcp_status` would show while the run could not call them (RER-1129). One that no longer
// answers the list (a server restarted on its deploy forgets its sessions) is no use to the run.
async function relistTools(server: McpServer, session: Session): Promise<boolean> {
    try {
        session.tools = await listAllTools(session.client, { timeout: MCP_CONNECT_TIMEOUT_MS })
        return true
    } catch (e) {
        logger.warn({ server: server.name, err: (e as Error).message }, 'mcp: tools not listed again, dialing the server afresh')
        return false
    }
}

// A run holds the handle for as long as it lasts, which can outlive the connection it was given:
// closed as idle between two of its calls, or dropped by the server. A call made on a connection
// the pool no longer holds dials the server again rather than failing on the closed client.
export async function acquireMcp(agentId: string, server: McpServer, spawn: McpSpawn, vaultOwnerId = agentId): Promise<PooledMcp | null> {
    let first = await connect(agentId, server, spawn, vaultOwnerId)
    if (first?.reused && !(await relistTools(server, first.session))) {
        void drop(first.key, first.entry)
        first = await connect(agentId, server, spawn, vaultOwnerId)
    }
    if (!first) return null
    const held = first
    return {
        agentId,
        name: server.name,
        tools: held.session.tools,
        call: async (name, args, options) => {
            const live = entries.get(held.key) === held.entry ? held : await connect(agentId, server, spawn, vaultOwnerId)
            if (!live) throw new Error(`server "${server.name}" unreachable`)
            live.entry.inFlight++
            const slot: CallSlot = {}
            try {
                const result = await callSlots.run(slot, () => callMcpTool(live.session.client, name, args, options))
                clearRefusedCall(server)
                return result
            } catch (error) {
                throw (await deniedCall(server.name, error, slot.denied)) ?? droppedCall(server.name, error, options)
            } finally {
                live.entry.inFlight--
                arm(live.key, live.entry)
            }
        },
    }
}

// The environment a stdio server got when the CLI started it: what the engine inherits to any
// agent process (PATH, HOME, locale…), the agent's keys, and its workspace as the working
// directory. Never the engine's secrets, which a package fetched from npm has no business reading.
// Nor the class of the run that asks: a pooled connection serves every run of the coworker, and a
// spawn that differed between a person's run and a routine would close the one for the other.
export function agentMcpSpawn(agent: Pick<LoadedAgent, 'id' | 'env' | 'config' | 'hubAgentId'>): McpSpawn {
    const { cwd, env } = agentProcessEnv({ ...agent, runClass: undefined, runSessionId: undefined }, { vault: false })
    return { cwd, env: childProcessEnv(env) }
}

// The agent's MCP servers that answered, on the pooled connections, in the order it declares them.
export async function pooledMcpServers(agent: LoadedAgent): Promise<PooledMcp[]> {
    const spawn = agentMcpSpawn(agent)
    const prepared = await Promise.all(agentMcpServers(agent).map(server => prepareMcpServer(agent.id, server, agent.env, agent.hubAgentId)))
    const pooled = await Promise.all(prepared.map(server => acquireMcp(agent.id, server, spawn, agent.hubAgentId)))
    return pooled.filter(server => server !== null)
}

// For the providers the engine drives itself: the servers' tools, served by the pooled connections.
export function pooledMcpToolSet(servers: PooledMcp[], schemaOnError = false): ToolSet {
    const tools: ToolSet = {}
    for (const server of servers)
        Object.assign(
            tools,
            mcpToolSet(server.name, server.tools, (name, args) => server.call(name, args, MCP_TOOL_CALL_OPTIONS), schemaOnError)
        )
    return tools
}

// The agent's connections are closed rather than left to idle out, all of them or those to the
// servers it no longer declares.
export function releaseAgentMcp(agentId: string, keep: string[] = []): void {
    const prefix = `${agentId}\u0000`
    for (const [key, entry] of entries) if (key.startsWith(prefix) && !keep.includes(key.slice(prefix.length))) drop(key, entry)
}

export async function closeAllMcp(): Promise<void> {
    await Promise.all([...entries].map(([key, entry]) => drop(key, entry)))
}

export function pooledMcpCount(): number {
    return entries.size
}
