import { bestEffort, errorMessage } from '@rerun/contracts'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { McpServer as SdkMcpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { McpSdkServerConfigWithInstance } from 'ai-sdk-provider-claude-code'
import type { LoadedAgent, McpServer } from '../agents/types.js'
import { acquireMcp, agentMcpSpawn, mcpBearerFor, type PooledMcp } from './mcp-pool.js'
import { agentConnectorStates } from './mcp-index.js'
import type { AgentMcpServer } from '../vault/runtime.js'
import { findVaultItem } from '../vault/store.js'
import { mcpToolNameFor, modelReadyMcpTool, resolveTransport, type McpCallResult, type McpTool } from './mcp.js'
import { capToolResult, TOOL_RESULT_CHAR_LIMIT } from './builtin/tool-result-file.js'
import { logger } from '../lib/logger.js'
import type { GuardText } from '../security/guard.js'

// A server the engine already holds a connection to, as the run hands it to a provider: the CLI is
// given the relay in its place, the stored entry stays for the providers that dial it themselves.
// Codex takes no in-process server, so it reaches the relay over loopback HTTP (`relayHttp`).
// `guard` is what the run does to the text a relayed server returns, written outside the workspace.
export type RunMcpServer = McpServer & { relay?: PooledMcp; relayHttp?: { url: string; bearerToken: string }; guard?: GuardText }

// An in-process server under the original name, so the CLI still sees `mcp__<server>__<tool>` and
// nothing downstream (allowed tools, hooks, the chat) can tell. Every call is passed on to the pooled
// connection as the model made it. The listed schemas go through `modelReadyMcpTool`: the CLI never
// hands the model a tool whose schema has a root `anyOf`, so the mail server's send_email,
// reply_to_email and continue_email_thread answered "No such tool available".
export function relayMcpServer(relay: PooledMcp, callOptions: RequestOptions, guard?: GuardText): McpSdkServerConfigWithInstance {
    return { type: 'sdk', name: relay.name, instance: relayServer(relay, callOptions, guard) }
}

function relayServer(relay: PooledMcp, callOptions: RequestOptions, guard?: GuardText): SdkMcpServer {
    const server = new SdkMcpServer({ name: relay.name, version: '1.0.0' }, { capabilities: { tools: {} } })
    const tools = relay.tools.map(tool => withoutOutputSchema(modelReadyMcpTool(relay.name, tool)))
    server.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
    server.server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
        try {
            const signal = callOptions.signal ? AbortSignal.any([callOptions.signal, extra.signal]) : extra.signal
            const result = await relay.call(request.params.name, request.params.arguments ?? {}, { ...callOptions, signal })
            const shown = guard ? (text: string) => guard(`mcp:${relay.name}`, text) : undefined
            return await capRelayedResult(relay.agentId, mcpToolNameFor('claude', relay.name, request.params.name), result, shown)
        } catch (error) {
            return { isError: true, content: [{ type: 'text' as const, text: errorMessage(error) }] }
        }
    })
    return server
}

// A cut result goes out without its structured part, which would carry the whole of it again, so
// the CLI is never told of an output schema it would then hold the result to.
function withoutOutputSchema(tool: McpTool): McpTool {
    const { outputSchema: _outputSchema, ...listed } = tool
    return listed
}

type ContentPart = { type: string; text?: string; resource?: { text?: unknown } }

// What the model reads of a part: its text, or the text of the resource it embeds. GitHub's server
// answers a file read with the file as a resource, up to 546,000 characters in production (06/12/2026).
function readText(part: ContentPart): string | undefined {
    if (part.type === 'text') return part.text ?? ''
    if (part.type === 'resource' && typeof part.resource?.text === 'string') return part.resource.text
    return undefined
}

// The same limit as every other tool result: the text the model would read is cut and saved whole,
// an image it sees as an image stays. Once the text goes through `guard`, the structured part, which
// would carry it again as it came, is dropped.
async function capRelayedResult(agentId: string, toolName: string, result: McpCallResult, guard?: (text: string) => Promise<string>): Promise<McpCallResult> {
    if (!('content' in result) || !Array.isArray(result.content)) return result
    const content = result.content as ContentPart[]
    const texts = content.map(readText).filter((text): text is string => text !== undefined)
    const text = texts.length > 0 ? texts.join('\n') : (JSON.stringify(result.structuredContent ?? '') ?? '')
    const carriesText = texts.length > 0 || result.structuredContent !== undefined
    if (text.length <= TOOL_RESULT_CHAR_LIMIT && (!guard || !carriesText)) return result
    const { structuredContent: _structuredContent, ...rest } = result
    return { ...rest, content: [{ type: 'text', text: await capToolResult(agentId, toolName, text, guard) }, ...content.filter(part => readText(part) === undefined)] } as McpCallResult
}

export type HttpRelays = { servers: RunMcpServer[]; close: () => Promise<void> }

// The relays of one run on 127.0.0.1, one path per server, behind a token only this run knows. Each
// request gets a fresh stateless server: Codex keeps no session with it, the pool keeps the connection.
export async function serveRelaysOverHttp(servers: RunMcpServer[], callOptions: RequestOptions): Promise<HttpRelays> {
    const relays = new Map<string, RunMcpServer & { relay: PooledMcp }>(servers.flatMap(server => (server.relay ? [[`/${encodeURIComponent(server.name)}`, { ...server, relay: server.relay }] as const] : [])))
    if (relays.size === 0) return { servers, close: async () => {} }
    const bearerToken = randomBytes(32).toString('hex')
    const httpServer = createServer((req, res) => {
        const relayed = relays.get(req.url?.split('?')[0] ?? '')
        if (req.headers.authorization !== `Bearer ${bearerToken}`) return void res.writeHead(401).end()
        if (!relayed) return void res.writeHead(404).end()
        const { relay } = relayed
        const server = relayServer(relay, callOptions, relayed.guard)
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        res.on('close', () => bestEffort(Promise.all([transport.close(), server.close()]), 'closing an MCP relay request failed'))
        server
            .connect(transport)
            .then(() => transport.handleRequest(req, res))
            .catch(error => {
                logger.warn({ err: error, server: relay.name }, 'mcp relay: request failed')
                if (!res.headersSent) res.writeHead(500).end()
            })
    })
    await new Promise<void>((resolve, reject) => {
        httpServer.once('error', reject)
        httpServer.listen(0, '127.0.0.1', () => resolve())
    })
    const { port } = httpServer.address() as AddressInfo
    return {
        servers: servers.map(server => (server.relay ? { ...server, relayHttp: { url: `http://127.0.0.1:${port}/${encodeURIComponent(server.name)}`, bearerToken } } : server)),
        // `close` alone waits on every connection still open: a stream Codex holds, a call in flight.
        close: () =>
            new Promise(resolve => {
                httpServer.close(() => resolve())
                httpServer.closeAllConnections()
            }),
    }
}

// Each server the pool can hold carries its relay; one it cannot reach stays as declared, and the CLI
// dials it itself as it always did. A remote one that never answered is named in `leftOut` all the same:
// the CLI may well give up on it too, and the coworker would be told it is connected (RER-2016).
// `declared` are the servers as the agent declares them, before they were prepared: the relay reads its
// OAuth bearer from them on every call.
//
// A custom server of the Vault the pool cannot reach is left out of the run instead: handed to the CLI,
// its keys would sit in the CLI's arguments, which any process of the coworker reads (RER-1627). When it
// never answered, its name comes back in `leftOut`, so the coworker is told it is out of reach rather
// than signed in (RER-1689); one that refused the run keeps the words `mcp_status` gets from it.
export async function withPooledRelays(agent: Pick<LoadedAgent, 'id' | 'env' | 'config' | 'hubAgentId'>, servers: McpServer[], guard?: GuardText, declared: AgentMcpServer[] = []): Promise<{ servers: RunMcpServer[]; leftOut: string[] }> {
    const spawn = agentMcpSpawn(agent)
    const states = await agentConnectorStates(agent)
    const held = await Promise.all(
        servers.map(async (server): Promise<{ server: RunMcpServer | null; unreachable: boolean }> => {
            const own = declared.find(candidate => candidate.name === server.name)
            let unreachable = false
            const relay = await acquireMcp(agent.id, server, spawn, agent.hubAgentId, own ? mcpBearerFor(agent, own, states.get(own.name)) : undefined, () => (unreachable = true))
            if (relay) return { server: { ...server, relay, guard }, unreachable }
            if (own?.vaultItemId && findVaultItem(own.vaultItemId)?.config.kind === 'mcp') {
                logger.warn({ agent: agent.id, server: server.name }, 'mcp: a custom server of the Vault the pool could not reach is left out of the run')
                return { server: null, unreachable }
            }
            return { server, unreachable: unreachable && resolveTransport(server) !== 'stdio' }
        })
    )
    return {
        servers: held.flatMap(entry => (entry.server ? [entry.server] : [])),
        leftOut: held.flatMap((entry, index) => (entry.unreachable ? [servers[index]!.name] : [])),
    }
}
