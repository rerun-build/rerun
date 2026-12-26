import { dynamicTool, jsonSchema, type ToolSet } from 'ai'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { extractWWWAuthenticateParams } from '@modelcontextprotocol/sdk/client/auth.js'
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js'
import type { FetchLike, Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { CallToolResultSchema, ErrorCode, ListToolsResultSchema, McpError, ToolSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { bestEffort, type McpLaunch, type McpTransport, type Provider } from '@rerun/contracts'
import { CLI_PROVIDERS, type McpServer } from '../agents/types.js'
import { agentMcpCredentialsDir, vaultMcpCredentialsDir, workspaceDir } from '../config/paths.js'
import { serverCarriesCredential, withAuth } from './mcp-auth.js'
import { withHubHeaders } from './mcp-hub-headers.js'
import { withInstalledPackage } from './mcp-packages.js'
import { RemoteStdioTransport } from './mcp-remote-transport.js'
import { declaredMcpLaunch } from '../remote/mcp-launch.js'
import { fileVariables, materializeFileSecrets } from './mcp-file-secrets.js'
import { resolveServerSecrets } from './mcp-resolve.js'
import { findVaultItem } from '../vault/store.js'
import type { AgentMcpServer } from '../vault/runtime.js'
import { toToolInputSchema } from './mcp-schema.js'
import { logger } from '../lib/logger.js'
import { isInheritedEnvVar } from '../lib/child-env.js'

// What a stdio server started for an agent runs in: the bare essentials of the engine's own
// environment, the agent's keys, and its workspace as the working directory. Never the engine's
// `process.env`, which holds its API key: a probe asked for by the agent itself spawns the command too.
export type McpSpawn = { cwd: string; env: Record<string, string> }
// The SDK's own schema drops a tool's `securitySchemes`, which says which tools need a sign-in (RER-1739).
// Kept as it comes: a malformed value of one server never fails its whole list.
const LISTED_TOOLS = ListToolsResultSchema.extend({ tools: z.array(ToolSchema.extend({ securitySchemes: z.unknown().optional() })) })
export type McpTool = z.infer<typeof LISTED_TOOLS>['tools'][number]
export type McpCallResult = Awaited<ReturnType<Client['callTool']>>
export type McpCall = (name: string, args: Record<string, unknown>) => Promise<McpCallResult>
// `launch`: for a server on a linked computer, how it was declared before its secrets were resolved.
export type PreparedMcpServer = McpServer & { launch?: McpLaunch | null }
// `tools`: what a test shows of each tool, its name, its title and whether it reads.
export type McpProbe = { ok: boolean; transport: McpTransport; toolNames: string[]; tools: McpProbedTool[]; error?: string }
export type McpProbedTool = Pick<McpTool, 'name' | 'title' | 'annotations'>

// The name the model of a run sees for a server's tool: the CLIs namespace it themselves, Rerun's own
// loop registers it through `mcpToolSet`.
export function mcpToolNameFor(provider: Provider | undefined, serverName: string, toolName: string): string {
    return provider && CLI_PROVIDERS.has(provider) ? `mcp__${serverName}__${toolName}` : `${serverName}_${toolName}`
}

export function resolveTransport(server: McpServer): McpTransport {
    if (server.transport) return server.transport
    if (server.command) return 'stdio'
    if (server.url) return server.url.replace(/\/+$/, '').endsWith('/sse') ? 'sse' : 'http'
    return 'stdio'
}

// A server that grants little at sign-in answers a call needing more with 403 insufficient_scope and
// the scopes it wants in its challenge (MCP step-up authorization). The SDK reads it only for a client
// that signs in by itself; the engine's bearer comes from the hub, so the scopes are handed up instead.
// A 401 is handed up too: some servers (Google's) open their handshake to anyone and only check the
// caller on a tool call.
export type McpDialHooks = { onInsufficientScope?: (scopes: string[]) => void; onUnauthorized?: () => void }

function challengeFetch({ onInsufficientScope, onUnauthorized }: McpDialHooks): FetchLike {
    return async (url, init) => {
        const res = await fetch(url, init)
        if (res.status === 401) onUnauthorized?.()
        if (res.status !== 403 || !onInsufficientScope) return res
        const { error, scope } = extractWWWAuthenticateParams(res)
        const scopes = scope?.split(/\s+/).filter(Boolean) ?? []
        if (error === 'insufficient_scope' && scopes.length > 0) onInsufficientScope(scopes)
        return res
    }
}

// The addresses that refused a tool call made with no credential at all. Their handshake answering is
// no sign they are connected: the probe reads them as a sign-in to make. Kept by address rather than
// by coworker, so every coworker and Vault entry dialing it bare reads the same refusal.
const refusedWithoutCredential = new Set<string>()

const dialedBare = (server: McpServer): server is McpServer & { url: string } => resolveTransport(server) === 'http' && !!server.url && Object.keys(server.headers).length === 0

export function noteRefusedCall(server: McpServer): void {
    if (dialedBare(server)) refusedWithoutCredential.add(server.url)
}

export function clearRefusedCall(server: McpServer): void {
    if (dialedBare(server)) refusedWithoutCredential.delete(server.url)
}

// The OpenAI Apps SDK convention (CapCut's server, RER-1739): a server answers every request with a
// 200, declares the sign-in each tool needs in `securitySchemes`, and asks for it inside a tool's
// result, in `_meta["mcp/www_authenticate"]`, never with a 401.
type SecurityScheme = { type?: unknown }

function declaredSchemes(tool: McpTool): SecurityScheme[] | null {
    const schemes = tool.securitySchemes ?? tool._meta?.securitySchemes
    return Array.isArray(schemes) && schemes.length > 0 ? (schemes as SecurityScheme[]) : null
}

function toolsAwaitSignIn(tools: McpTool[]): boolean {
    return tools.some(tool => declaredSchemes(tool)?.every(scheme => scheme.type === 'oauth2') === true)
}

export function challengedInResult(result: McpCallResult): boolean {
    const { isError, _meta } = result as { isError?: boolean; _meta?: Record<string, unknown> }
    const challenge = _meta?.['mcp/www_authenticate']
    return isError === true && (Array.isArray(challenge) ? challenge.length > 0 : typeof challenge === 'string')
}

function buildTransport(server: PreparedMcpServer, spawn: McpSpawn, hooks?: McpDialHooks): Transport | null {
    const kind = resolveTransport(server)
    if (kind === 'stdio') {
        if (!server.command) return null
        // Only what the server declares goes to the computer: the engine's spawn environment is its own.
        if (server.runsOn) return new RemoteStdioTransport({ name: server.name, command: server.command, args: server.args, env: server.env, runsOn: server.runsOn, launch: server.launch ?? null })
        const env = { ...spawn.env, ...server.env }
        return new StdioClientTransport({ command: server.command, args: server.args, env, cwd: spawn.cwd })
    }
    if (!server.url) return null
    const url = new URL(server.url)
    const headers = Object.keys(server.headers).length > 0 ? server.headers : undefined
    if (kind === 'http') {
        const hooked = hooks?.onInsufficientScope || hooks?.onUnauthorized
        return new StreamableHTTPClientTransport(url, { ...(headers ? { requestInit: { headers } } : {}), ...(hooked ? { fetch: challengeFetch(hooks) } : {}) })
    }
    return new SSEClientTransport(url, headers ? { requestInit: { headers } } : undefined)
}

// A server may split its tools over several pages: ElevenLabs serves 245 in five, and its first page
// holds nothing but the voice-agent tools.
export async function listAllTools(client: Client, options?: RequestOptions): Promise<McpTool[]> {
    const tools: McpTool[] = []
    const seenCursors = new Set<string>()
    let cursor: string | undefined
    do {
        const page = await client.request({ method: 'tools/list', params: cursor ? { cursor } : undefined }, LISTED_TOOLS, options)
        tools.push(...page.tools)
        cursor = page.nextCursor && !seenCursors.has(page.nextCursor) ? page.nextCursor : undefined
        if (cursor) seenCursors.add(cursor)
    } while (cursor)
    return tools
}

export async function openMcpClient(server: PreparedMcpServer, spawn: McpSpawn, hooks?: McpDialHooks): Promise<{ client: Client; tools: McpTool[] }> {
    const transport = buildTransport(server, spawn, hooks)
    if (!transport) throw new Error(`server "${server.name}" needs a command (stdio) or a url (sse/http)`)
    const client = new Client({ name: 'rerun-engine', version: '1.0.0' })
    try {
        await client.connect(transport)
        return { client, tools: await listAllTools(client) }
    } catch (e) {
        await client.close().catch(() => {})
        throw transport instanceof RemoteStdioTransport && transport.stopReason ? transport.stopReason : e
    }
}

// `client.callTool` checks `structuredContent` against the tool's outputSchema even on an error, so a
// server whose error result breaks its own schema (Kie.ai answers `{ success: false, error }` where it
// promises a task_id) read as "does not match the tool's output schema" and its reason was lost. The
// error goes out without its structured part.
export async function callMcpTool(client: Client, name: string, args: Record<string, unknown>, options?: RequestOptions): Promise<McpCallResult> {
    const result = await client.request({ method: 'tools/call', params: { name, arguments: args } }, CallToolResultSchema, options)
    if (!result.isError) return result
    const { structuredContent: _structuredContent, ...error } = result
    return error
}

// A tool as the model may be handed it, whichever provider carries it: a root union Anthropic would
// refuse is lifted into plain properties, and the rule it carried is appended to the description.
export function modelReadyMcpTool(serverName: string, tool: McpTool): McpTool {
    const { schema, note } = toToolInputSchema(tool.inputSchema)
    if (schema === tool.inputSchema) return tool
    logger.debug({ server: serverName, tool: tool.name }, 'mcp: tool schema normalised')
    const description = tool.description ?? tool.name
    return { ...tool, description: note ? `${description}\n\n${note}` : description, inputSchema: schema as McpTool['inputSchema'] }
}

// A tool the model is not sent is sometimes called before its schema was read: with `schemaOnError`
// its first refusal in the run carries the schema, so the next call is the right one. The refusals
// after it find the schema in the conversation already, and leave it out.
function callCarryingSchema(call: McpCall, tool: McpTool): (args: Record<string, unknown>) => Promise<string> {
    let schemaGiven = false
    const refused = (error: unknown): string => {
        const answer = schemaGiven ? { error } : { error, inputSchema: tool.inputSchema }
        schemaGiven = true
        return JSON.stringify(answer)
    }
    return async args => {
        try {
            const result = await call(tool.name, args)
            return result.isError ? refused(result.content) : JSON.stringify(result.content)
        } catch (error) {
            if (error instanceof McpError && error.code === ErrorCode.InvalidParams) return refused(error.message)
            throw error
        }
    }
}

// The server's tools as AI SDK tools named `<server>_<tool>`, for the providers the engine drives itself.
export function mcpToolSet(serverName: string, tools: McpTool[], call: McpCall, schemaOnError = false): ToolSet {
    const set: ToolSet = {}
    for (const original of tools) {
        const t = modelReadyMcpTool(serverName, original)
        const run = schemaOnError ? callCarryingSchema(call, t) : async (args: Record<string, unknown>) => JSON.stringify((await call(t.name, args)).content)
        set[mcpToolNameFor(undefined, serverName, t.name)] = dynamicTool({
            description: t.description ?? t.name,
            inputSchema: jsonSchema(t.inputSchema),
            execute: async args => run(args as Record<string, unknown>),
        })
    }
    return set
}

// The only way to turn a stored server into a dialable one, and the order is forced: the OAuth
// bearer first, then the `${file:VAR}`s written to their files, then the agent's ${VAR}s — the url has to be resolved before it can be recognised
// as ours — then the hub identity headers last, so they are literal and final. An `npx` launch is
// swapped for the package installed once, when it is. `${RERUN_WORKSPACE}` names the agent's own
// workspace, for a server that needs an absolute folder (the mail server's attachment root).
// `hubAgentId` is who the hub sees calling: the agent itself, or the coworker a delegate works for.
//
// A server of a Vault item resolves its ${VAR}s against that item's secrets only, never the
// coworker's nor another item's, and takes its bearer from the item's own token. `${RERUN_AGENT_ID}`
// names the coworker calling, which an item shared by several cannot carry as a literal.
export async function prepareMcpServer(agentId: string, server: AgentMcpServer, env: Record<string, string>, hubAgentId = agentId): Promise<PreparedMcpServer> {
    const { vaultItemId, ...plain } = server
    // A server on a linked computer starts there as declared: no package installed on this machine,
    // no secret written to a file of its disk. Its declared launch rides along for the computer's yes.
    const onComputer = server.runsOn !== undefined && resolveTransport(server) === 'stdio'
    const installed = (prepared: McpServer): PreparedMcpServer => (onComputer ? { ...prepared, launch: declaredMcpLaunch(server) } : withInstalledPackage(prepared))
    const asFileSecrets = (prepared: McpServer, resolvable: Record<string, string>, dir: string) => (onComputer ? Promise.resolve(prepared) : materializeFileSecrets(prepared, resolvable, dir))
    if (vaultItemId) {
        const item = findVaultItem(vaultItemId)
        const resolvable = { ...(item?.env ?? {}), RERUN_WORKSPACE: workspaceDir(agentId), RERUN_AGENT_ID: hubAgentId }
        const { vaultItemId: _tag, ...authed } = (await withAuth(agentId, server)) as AgentMcpServer
        // A command the item starts reads its secrets from its environment, as a package installed
        // with an API key expects to: the item's own, which the spawn of the coworker no longer carries.
        // A variable the server reads as a file reaches it as a path only, never as its value.
        // On this machine the coworker's own variables are emptied over the spawn, which still carries
        // them: a stale copy under the same name would win over the Vault in silence (RER-1191). The
        // system ones (PATH, HOME, the locale) stay. A linked computer gets the item's variables only.
        const asFiles = fileVariables(authed)
        const itemEnv = Object.fromEntries(Object.entries(item?.env ?? {}).filter(([key]) => !asFiles.has(key)))
        const coworkerOnly = onComputer ? {} : Object.fromEntries(Object.keys(env).filter(key => !isInheritedEnvVar(key)).map(key => [key, '']))
        const withItemEnv = authed.command ? { ...authed, env: { ...coworkerOnly, ...itemEnv, ...authed.env } } : authed
        const withFiles = await asFileSecrets(withItemEnv, resolvable, vaultMcpCredentialsDir(vaultItemId))
        return installed(withHubHeaders(resolveServerSecrets(withFiles, resolvable), hubAgentId, vaultItemId))
    }
    const resolvable = { ...env, RERUN_WORKSPACE: workspaceDir(agentId) }
    const withFiles = await asFileSecrets(await withAuth(agentId, plain), resolvable, agentMcpCredentialsDir(agentId))
    return installed(withHubHeaders(resolveServerSecrets(withFiles, resolvable), hubAgentId))
}

class McpProbeTimeoutError extends Error {
    constructor(timeoutMs: number) {
        super(`no answer within ${Math.round(timeoutMs / 1000)}s`)
    }
}

// A client that answers after the deadline is closed as soon as it shows up, so a slow stdio
// server never outlives the probe that gave up on it.
async function withDeadline<T extends { client: Client }>(opening: Promise<T>, timeoutMs: number | undefined): Promise<T> {
    if (timeoutMs === undefined) return opening
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new McpProbeTimeoutError(timeoutMs)), timeoutMs)
    })
    try {
        return await Promise.race([opening, deadline])
    } catch (e) {
        // An opening that fails past the deadline was already reported as the timeout.
        if (e instanceof McpProbeTimeoutError) void opening.then(({ client }) => bestEffort(client.close(), 'closing an MCP server that opened past its deadline failed'), () => {})
        throw e
    } finally {
        clearTimeout(timer)
    }
}

// The SDK keeps the HTTP status on `code` and only quotes the response body in the message, so a
// bare 401 (Linear answers one with an empty body) would read as an unexplained failure, never as a
// sign-in to make.
// A server nobody answers for fails in fetch as a bare "fetch failed", the reason only on its cause.
function probeErrorMessage(e: unknown): string {
    const message = (e as Error).message
    const code = (e as { code?: unknown }).code
    if (typeof code === 'number' && code >= 400 && !message.includes(String(code))) return `${message.trimEnd()} (HTTP ${code})`
    const causeCode = (e as { cause?: { code?: unknown } }).cause?.code
    return typeof causeCode === 'string' && !message.includes(causeCode) ? `${message.trimEnd()} (${causeCode})` : message
}

export async function probeMcp(agentId: string, server: AgentMcpServer, env: Record<string, string>, opts: { spawn: McpSpawn; timeoutMs?: number }): Promise<McpProbe> {
    const transport = resolveTransport(server)
    try {
        const opening = prepareMcpServer(agentId, server, env).then(async prepared => {
            const opened = await openMcpClient(prepared, opts.spawn)
            const bare = dialedBare(prepared) && !serverCarriesCredential(server)
            return { ...opened, refused: bare && refusedWithoutCredential.has(prepared.url), declaresSignIn: bare && toolsAwaitSignIn(opened.tools) }
        })
        const { client, tools, refused, declaresSignIn } = await withDeadline(opening, opts.timeoutMs)
        await client.close().catch(() => {})
        if (refused) {
            return { ok: false, transport, toolNames: [], tools: [], error: 'HTTP 401: the server refused a tool call made without credentials' }
        }
        if (declaresSignIn) {
            return { ok: false, transport, toolNames: [], tools: [], error: 'HTTP 401: the server declares tools that need a sign-in' }
        }
        return { ok: true, transport, toolNames: tools.map(t => t.name), tools: tools.map(({ name, title, annotations }) => ({ name, title, annotations })) }
    } catch (e) {
        return { ok: false, transport, toolNames: [], tools: [], error: probeErrorMessage(e) }
    }
}
