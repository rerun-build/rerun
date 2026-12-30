import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import type { ToolSet } from 'ai'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { DEFAULT_REQUEST_TIMEOUT_MSEC, type RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { LoadedAgent, McpServer } from '../agents/types.js'
import type { ConnectorServerState } from '../services/registry.js'
import { agentProcessEnv } from '../agents/process-env.js'
import { agentMcpServers, recordMissingScopes, type AgentMcpServer } from '../vault/runtime.js'
import { currentBearer } from './mcp-auth.js'
import { agentConnectorStates, mcpSignInStep } from './mcp-index.js'
import { readKnownMcpTools, saveKnownMcpTools } from '../db/repos/mcp-tools.js'
import { childProcessEnv } from '../lib/child-env.js'
import { logger } from '../lib/logger.js'
import { withRetry } from '../lib/retry.js'
import { callMcpTool, challengedInResult, clearRefusedCall, listAllTools, mcpToolSet, noteRefusedCall, openMcpClient, prepareMcpServer, resolveTransport, type McpCallResult, type McpSpawn, type McpTool } from './mcp.js'

// A CLI provider starts a new process for every message, and that process used to connect to every
// MCP server of the agent before calling the model: up to several seconds per message. The engine
// keeps the connections instead, so only the first message after a quiet spell pays for them.
export const MCP_IDLE_MS = 10 * 60 * 1000
// A server that has not answered by then is left out of this run rather than holding it up. Its
// attempt is dropped too, so the next run dials it afresh instead of waiting on the same one.
export const MCP_CONNECT_TIMEOUT_MS = 20_000
// A dial to a remote server that failed fast without an answer (a SYN lost on the way, RER-1689) is made
// again after these pauses, inside the same connect budget: one lost packet no longer leaves the server
// out of the run. A server that answered (401, 403, 5xx), a command that would not start, or a dial that
// waited for long is not dialed again.
export const MCP_DIAL_RETRY_PAUSES_MS = [1_000, 3_000]
const MCP_FAST_FAILURE_MS = 2_000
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
// Connections a new one replaced (a refreshed bearer) while a call was still out on them: closed once
// their last call answers, so a long tool of another run is not cut by the refresh.
const retiring = new Map<Entry, string>()

const keyOf = (agentId: string, name: string) => `${agentId}\u0000${name}`

// Anything that changes how the server is dialed: a refreshed OAuth bearer, an edited command, a
// new agent key. The connection opened with the old values is dropped for a new one.
function fingerprintOf(server: McpServer, spawn: McpSpawn): string {
    const dialed = [resolveTransport(server), server.command, server.args, server.env, server.url, server.headers, spawn.cwd, spawn.env, server.runsOn]
    return createHash('sha256').update(JSON.stringify(dialed)).digest('hex')
}

function drop(key: string, entry: Entry): Promise<void> {
    if (!retiring.delete(entry)) {
        if (entries.get(key) !== entry) return Promise.resolve()
        entries.delete(key)
    }
    clearTimeout(entry.timer)
    return entry.opening.then(({ client }) => client.close()).catch(() => {})
}

function retire(key: string, entry: Entry): void {
    if (entry.inFlight === 0) return void drop(key, entry)
    entries.delete(key)
    clearTimeout(entry.timer)
    retiring.set(entry, key)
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
    if (current) retire(key, current)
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

// The OAuth bearer of a server, asked for on every dial and call. `refused` is one the server just
// turned down, to refresh even before its expiry. `signInStep` is how the server is signed in again.
export type McpBearer = { token: (refused?: string) => Promise<string | null>; signInStep: string }

const isUnauthorized = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 401

// The SDK keeps the HTTP status of the server's answer on `code`: such a server was reached.
const answered = (error: unknown): boolean => {
    const code = (error as { code?: unknown } | null)?.code
    return typeof code === 'number' && code >= 400
}

// Turned down for good, unlike a 5xx: the proxy of a server too busy to answer says one in its place.
const refused = (error: unknown): boolean => answered(error) && (error as { code: number }).code < 500

const withBearer = (server: McpServer, token: string | null): McpServer => (token ? { ...server, headers: { ...server.headers, Authorization: `Bearer ${token}` } } : server)

type Dialed = { live: Live; token: string | null } | { error: Error; token: string | null }
type FailedDial = Extract<Dialed, { error: Error }>

// A bearer turned down is a sign-in to make again, never a server out of reach: the coworker is sent
// to the one place that can fix it. Dialed without a token, the server keeps its own words.
function failedDial(server: string, { error, token }: FailedDial, signInStep: string | undefined): Error {
    if (!isUnauthorized(error)) return new Error(`server "${server}" unreachable: ${error.message}`)
    if (!token) return error
    return refusedSignIn(server, signInStep)
}

function refusedSignIn(server: string, signInStep: string | undefined): Error {
    return new Error(`${server} refused the sign-in it was called with (HTTP 401): ${signInStep ?? 'ask the user to connect it again'}.`)
}

// The connection the agent already has to this server, or a new one. A server that cannot be reached
// answers why and is tried again on the next call, never kept as failed.
async function connect(agentId: string, server: McpServer, spawn: McpSpawn, vaultOwnerId: string, timeoutMs = MCP_CONNECT_TIMEOUT_MS): Promise<Live | Error> {
    const { key, entry, reused } = entryFor(agentId, server, spawn, vaultOwnerId)
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${Math.round(timeoutMs / 1000)}s`)), timeoutMs)
    })
    try {
        const session = await Promise.race([entry.opening, deadline])
        arm(key, entry)
        return { key, entry, session, reused }
    } catch (e) {
        drop(key, entry)
        logger.warn({ server: server.name, transport: resolveTransport(server), err: (e as Error).message }, 'mcp connect failed')
        return e instanceof Error ? e : new Error(String(e))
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

// Of the address alone: a refreshed bearer or a new key leaves the tools of the server what they were.
const addressHashOf = (server: McpServer): string => createHash('sha256').update(server.url ?? '').digest('hex')

async function rememberTools(agentId: string, server: McpServer, tools: McpTool[]): Promise<void> {
    try {
        await saveKnownMcpTools(agentId, server.name, { addressHash: addressHashOf(server), toolsJson: JSON.stringify(tools) })
    } catch (err) {
        logger.warn({ err, agent: agentId, server: server.name }, 'mcp: the tools of the server could not be remembered')
    }
}

async function rememberedTools(agentId: string, server: McpServer): Promise<McpTool[] | null> {
    try {
        const known = await readKnownMcpTools(agentId, server.name)
        return known?.addressHash === addressHashOf(server) ? (JSON.parse(known.toolsJson) as McpTool[]) : null
    } catch (err) {
        logger.warn({ err, agent: agentId, server: server.name }, 'mcp: the remembered tools of the server could not be read')
        return null
    }
}

async function callOn(live: Live, server: McpServer, name: string, args: Record<string, unknown>, options?: RequestOptions): Promise<CallResult> {
    live.entry.inFlight++
    const slot: CallSlot = {}
    try {
        const result = await callSlots.run(slot, () => callMcpTool(live.session.client, name, args, options))
        if (challengedInResult(result)) noteRefusedCall(server)
        else clearRefusedCall(server)
        return result
    } catch (error) {
        throw (await deniedCall(server.name, error, slot.denied)) ?? droppedCall(server.name, error, options)
    } finally {
        live.entry.inFlight--
        if (!retiring.has(live.entry)) arm(live.key, live.entry)
        else if (live.entry.inFlight === 0) void drop(live.key, live.entry)
    }
}

// A run holds the handle for as long as it lasts, which can outlive the connection it was given and
// the OAuth token it started with: closed as idle between two of its calls, dropped by the server, or
// past its expiry. Every call dials with the bearer of the moment, so the connection follows a refresh,
// and a bearer the server turns down is refreshed once and the call made again (RER-1131).
// A remote server too slow to answer at the start, as the hub is when every routine fires at the top of
// the hour, comes with the tools it listed last, and is dialed again by the first call (RER-2016). They
// are kept with `vaultOwnerId`: the database of a delegate goes away with it.
// `onUnreachable` hears of a server left out because it never answered, or answered that it is down, not
// one that refused the run.
export async function acquireMcp(agentId: string, server: McpServer, spawn: McpSpawn, vaultOwnerId = agentId, bearer?: McpBearer, onUnreachable?: () => void): Promise<PooledMcp | null> {
    const dialWith = async (token: string | null, timeoutMs?: number): Promise<Dialed> => {
        const live = await connect(agentId, withBearer(server, token), spawn, vaultOwnerId, timeoutMs)
        return live instanceof Error ? { error: live, token } : { live, token }
    }
    const renewed = async (token: string | null): Promise<string | null> => {
        if (!bearer || !token) return null
        const next = await bearer.token(token)
        return next && next !== token ? next : null
    }
    const dial = async (timeoutMs?: number): Promise<Dialed> => {
        const token = bearer ? await bearer.token() : null
        const dialed = await dialWith(token, timeoutMs)
        if (!('error' in dialed) || !isUnauthorized(dialed.error)) return dialed
        const next = await renewed(token)
        return next ? dialWith(next, timeoutMs) : dialed
    }
    const failed = (dialed: FailedDial) => failedDial(server.name, dialed, bearer?.signInStep)
    const remote = resolveTransport(server) !== 'stdio'
    // Only fast failures are dialed again, so the third dial still starts with most of the budget left.
    const dialInBudget = async (): Promise<Dialed> => {
        const started = Date.now()
        const attempt = async () => {
            const at = Date.now()
            const dialed = await dial(MCP_CONNECT_TIMEOUT_MS - (at - started))
            return { dialed, fast: Date.now() - at < MCP_FAST_FAILURE_MS }
        }
        const redial = ({ dialed, fast }: { dialed: Dialed; fast: boolean }) => 'error' in dialed && fast && remote && !answered(dialed.error)
        return (await withRetry(attempt, { delaysMs: MCP_DIAL_RETRY_PAUSES_MS, retryWhen: redial, retryOnError: () => false })).dialed
    }
    let first = await dialInBudget()
    if (!('error' in first) && first.live.reused && !(await relistTools(server, first.live.session))) {
        void drop(first.live.key, first.live.entry)
        first = await dialInBudget()
    }
    let tools: McpTool[]
    if ('error' in first) {
        if (refused(first.error)) return null
        const remembered = remote ? await rememberedTools(vaultOwnerId, server) : null
        if (!remembered?.length) {
            onUnreachable?.()
            return null
        }
        logger.info({ agent: agentId, server: server.name, tools: remembered.length }, 'mcp: no answer yet, the run starts with the tools the server listed last')
        tools = remembered
    } else {
        tools = first.live.session.tools
        if (remote) await rememberTools(vaultOwnerId, server, tools)
    }
    return {
        agentId,
        name: server.name,
        tools,
        call: async (name, args, options) => {
            const dialed = await dial()
            if ('error' in dialed) throw failed(dialed)
            // A bearer turned down by a 401 or by a challenge in the answer (CapCut answers 200 to a
            // revoked token, RER-1739) is refreshed once. A server dialed without a token keeps its own
            // words: they tell the coworker what it lacks.
            const callAgain = async (token: string): Promise<CallResult> => {
                const next = await renewed(token)
                if (!next) throw refusedSignIn(server.name, bearer?.signInStep)
                const again = await dialWith(next)
                if ('error' in again) throw failed(again)
                const retried = await callOn(again.live, server, name, args, options).catch(error => {
                    throw isUnauthorized(error) ? failed({ error: error as Error, token: again.token }) : error
                })
                if (challengedInResult(retried)) throw refusedSignIn(server.name, bearer?.signInStep)
                return retried
            }
            let result: CallResult
            try {
                result = await callOn(dialed.live, server, name, args, options)
            } catch (error) {
                if (!isUnauthorized(error) || !dialed.token) throw error
                return callAgain(dialed.token)
            }
            if (!dialed.token || !challengedInResult(result)) return result
            return callAgain(dialed.token)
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

// What a pooled server asks for its bearer: the token of the server as the agent declares it.
// `state` is set when a catalog app owns the server, which is then signed in again from its setup card.
export function mcpBearerFor(agent: Pick<LoadedAgent, 'id' | 'config'>, declared: AgentMcpServer, state?: ConnectorServerState): McpBearer {
    return { token: refused => currentBearer(agent.id, declared, refused), signInStep: mcpSignInStep(agent, declared, state) }
}

// The agent's MCP servers that answered, on the pooled connections, in the order it declares them.
// `onUnreachable` is told the name of each one left out because it never answered.
export async function pooledMcpServers(agent: LoadedAgent, onUnreachable?: (name: string) => void): Promise<PooledMcp[]> {
    const spawn = agentMcpSpawn(agent)
    const declared = agentMcpServers(agent)
    const [prepared, states] = await Promise.all([Promise.all(declared.map(server => prepareMcpServer(agent.id, server, agent.env, agent.hubAgentId))), agentConnectorStates(agent)])
    const pooled = await Promise.all(prepared.map((server, i) => acquireMcp(agent.id, server, spawn, agent.hubAgentId, mcpBearerFor(agent, declared[i]!, states.get(declared[i]!.name)), () => onUnreachable?.(server.name))))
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
    for (const [key, entry] of heldConnections()) if (key.startsWith(prefix) && !keep.includes(key.slice(prefix.length))) drop(key, entry)
}

export async function closeAllMcp(): Promise<void> {
    await Promise.all(heldConnections().map(([key, entry]) => drop(key, entry)))
}

const heldConnections = (): Array<[string, Entry]> => [...entries, ...[...retiring].map(([entry, key]): [string, Entry] => [key, entry])]

export function pooledMcpCount(): number {
    return entries.size
}
