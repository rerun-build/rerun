import type { ToolSet } from 'ai'
import { createCustomMcpServer, type McpServerConfig, type MinimalCallToolResult } from 'ai-sdk-provider-claude-code'
import { createSdkMcpServer, tool as codexTool, type CodexAppServerSettings, type LocalTool } from 'ai-sdk-provider-codex-cli'
import type { ZodObject, ZodRawShape, ZodType } from 'zod'
import { errorMessage, type McpServer } from '@rerun/contracts'
import { newId } from '../lib/ids.js'
import { resolveTransport } from '../tools/mcp.js'
import { relayMcpServer, type RunMcpServer } from '../tools/mcp-relay.js'
import { MCP_TOOL_CALL_OPTIONS, MCP_TOOL_MAX_MS, MCP_TOOL_TIMEOUT_MS } from '../tools/mcp-pool.js'
import { logger } from '../lib/logger.js'
import type { StoredScreenshot } from '../runtime/screenshots.js'
import { BRIDGE_SERVER_NAME } from './types.js'

// The MCP servers a CLI provider (Claude, Codex) is handed for a run: Rerun's own tools bridged
// under BRIDGE_SERVER_NAME, and the coworker's and the Vault's servers, relayed or dialed by the CLI.

// The package declares these but does not export them.
type CodexMcpServerConfig = NonNullable<CodexAppServerSettings['mcpServers']>[string]
export type CodexConfigOverrides = NonNullable<CodexAppServerSettings['configOverrides']>

function isZodSchema(schema: unknown): boolean {
    return !!schema && typeof schema === 'object' && ('_def' in schema || '~standard' in schema)
}

function bridgeableTools(tools: ToolSet): ToolSet {
    const out: ToolSet = {}
    for (const [name, t] of Object.entries(tools)) {
        if (typeof t.execute === 'function' && isZodSchema(t.inputSchema)) out[name] = t
    }
    return out
}

// A server the pool could not reach is dialed by the CLI itself, and waited on no longer than a relayed
// one: its `timeout` overrides the hour `MCP_TOOL_TIMEOUT` gives the bridge. One that runs on a linked
// computer is reached through the pool only: started here, it would run on the wrong machine.
function nativeMcpEntry(server: McpServer): McpServerConfig | null {
    if (server.runsOn) return null
    const kind = resolveTransport(server)
    const timeout = MCP_TOOL_TIMEOUT_MS
    if (kind === 'stdio') return server.command ? { type: 'stdio', command: server.command, args: server.args, env: server.env, timeout } : null
    if (!server.url) return null
    if (kind === 'http') return { type: 'http', url: server.url, headers: server.headers, timeout }
    return { type: 'sse', url: server.url, headers: server.headers, timeout }
}

export type ScreenshotLookup = (id: string) => StoredScreenshot | undefined

type BridgedTool = ToolSet[string]
type BridgeCall = { requestId?: unknown; signal?: AbortSignal }

const bridgeError = (message: string): MinimalCallToolResult => ({ isError: true, content: [{ type: 'text', text: message }] })

// What the model reads is the text the tool returned, as with any bridged tool. A result that names
// a screenshot of the run also carries the picture, which only this side of the bridge can attach.
export function claudeBridgeHandler(bridged: BridgedTool, screenshots?: ScreenshotLookup) {
    return async (args: Record<string, unknown>, extra: unknown): Promise<MinimalCallToolResult> => {
        const call = (extra ?? {}) as BridgeCall
        try {
            const result: unknown = await bridged.execute!(args, { toolCallId: call.requestId !== undefined ? String(call.requestId) : newId(), abortSignal: call.signal, messages: [] })
            const text = typeof result === 'string' ? result : (JSON.stringify(result) ?? 'undefined')
            const id = (result as { screenshotId?: unknown } | null)?.screenshotId
            const screenshot = typeof id === 'string' ? screenshots?.(id) : undefined
            return { content: [{ type: 'text', text }, ...(screenshot ? [{ type: 'image' as const, data: screenshot.image.toString('base64'), mimeType: screenshot.mediaType }] : [])] }
        } catch (error) {
            return bridgeError(errorMessage(error))
        }
    }
}

export function claudeMcpConfig(tools?: ToolSet, mcpServers: RunMcpServer[] = [], screenshots?: ScreenshotLookup): { mcpServers: Record<string, McpServerConfig>; allowedTools: string[] } {
    const bridged = tools ? bridgeableTools(tools) : {}
    const names = Object.keys(bridged)
    const servers: Record<string, McpServerConfig> = {}
    const allowedTools: string[] = []
    if (names.length) {
        // Rerun's own tools stay in every prompt, as on the APIs: only the servers of the coworker and
        // of the Vault wait behind the CLI's tool search (CLAUDE_TOOL_SEARCH).
        servers[BRIDGE_SERVER_NAME] = createCustomMcpServer({
            name: BRIDGE_SERVER_NAME,
            alwaysLoad: true,
            tools: Object.fromEntries(names.map(name => [name, { description: bridged[name]!.description ?? '', inputSchema: bridged[name]!.inputSchema as ZodObject<ZodRawShape>, handler: claudeBridgeHandler(bridged[name]!, screenshots) }])),
        })
        allowedTools.push(...names.map(n => `mcp__${BRIDGE_SERVER_NAME}__${n}`))
    }
    for (const server of mcpServers) {
        const entry = server.relay ? relayMcpServer(server.relay, MCP_TOOL_CALL_OPTIONS, server.guard) : nativeMcpEntry(server)
        if (!entry || server.name === BRIDGE_SERVER_NAME) continue
        servers[server.name] = entry
        allowedTools.push(`mcp__${server.name}`)
    }
    return { mcpServers: servers, allowedTools }
}

// A server the engine relays is reached on the relay, which cuts and saves a long result the way the
// Claude relay does. Codex has no SSE transport, so an SSE server it would dial itself is dropped
// rather than mangled into an http entry.
function codexMcpEntry(server: RunMcpServer): CodexMcpServerConfig | null {
    if (server.relayHttp) return { transport: 'http', url: server.relayHttp.url, httpHeaders: { Authorization: `Bearer ${server.relayHttp.bearerToken}` } }
    if (server.runsOn) return null
    const kind = resolveTransport(server)
    if (kind === 'stdio') return server.command ? { transport: 'stdio', command: server.command, args: server.args, env: server.env } : null
    if (kind === 'http' && server.url) return { transport: 'http', url: server.url, httpHeaders: server.headers }
    return null
}

// Codex's `tool()` takes `parameters` where the AI SDK takes `inputSchema`, and hands `execute` the
// parsed input alone, with no abort signal and no id of the model's call. A tool that has to stop
// with its run reads `RunContext.abortSignal` instead, and nothing can join on `toolCallId`.
function codexBridgedTools(tools: ToolSet): LocalTool[] {
    return Object.entries(bridgeableTools(tools)).map(([name, t]) =>
        codexTool({
            name,
            description: t.description ?? name,
            parameters: t.inputSchema as ZodType,
            execute: async input => t.execute!(input, { toolCallId: newId(), messages: [] }),
        }),
    )
}

export function codexMcpConfig(tools?: ToolSet, mcpServers: RunMcpServer[] = []): Record<string, CodexMcpServerConfig> {
    const servers: Record<string, CodexMcpServerConfig> = {}
    const bridged = tools ? codexBridgedTools(tools) : []
    if (bridged.length) servers[BRIDGE_SERVER_NAME] = createSdkMcpServer({ name: BRIDGE_SERVER_NAME, tools: bridged })
    for (const server of mcpServers) {
        const entry = codexMcpEntry(server)
        if (!entry || server.name === BRIDGE_SERVER_NAME) continue
        servers[server.name] = entry
    }
    return servers
}

// Codex drops a tool call at its own default timeout, while the pool still waits on a server that
// reports progress: a relayed server gets the pool's hour, so the pool decides, and the model reads
// its message rather than Codex's generic one.
export function codexRelayOverrides(mcpServers: RunMcpServer[]): CodexConfigOverrides {
    const relayed = mcpServers.filter(server => server.relayHttp && server.name !== BRIDGE_SERVER_NAME)
    return Object.fromEntries(relayed.map(server => [`mcp_servers.${server.name}.tool_timeout_sec`, MCP_TOOL_MAX_MS / 1000]))
}

// The namespace Codex files a server's tools under: its name with every other character turned to `_`
// (`nexus-qa-sonda` is `mcp__nexus_qa_sonda`, read back against 0.177).
const codexNamespaceOf = (serverName: string): string => `mcp__${serverName.replace(/[^A-Za-z0-9_]/g, '_')}`

// Under the catalog's code_mode_only, a namespace left off this list is only reachable from inside
// `exec`, where Rerun's prompt never sends the model: a server lent to the coworker looked missing
// (RER-1641), or cost a search and two scripts per call. Every server of the run is listed, however
// many tools it has: gpt-6-luna took 305 direct MCP tools and called the last one directly (0.177).
// Two servers whose names clean to the same namespace are filed by Codex under hashed ones instead,
// which no name here would reach: they stay deferred.
export function codexDirectNamespaces(mcpServers: RunMcpServer[], extra: readonly string[] = []): CodexConfigOverrides {
    const byNamespace = new Map<string, string[]>()
    for (const server of mcpServers) {
        if (server.name === BRIDGE_SERVER_NAME || !codexMcpEntry(server)) continue
        const namespace = codexNamespaceOf(server.name)
        byNamespace.set(namespace, [...(byNamespace.get(namespace) ?? []), server.name])
    }
    const namespaces = [codexNamespaceOf(BRIDGE_SERVER_NAME), ...extra]
    for (const [namespace, servers] of byNamespace) {
        if (servers.length === 1) namespaces.push(namespace)
        else logger.warn({ servers, namespace }, 'codex: MCP servers whose names clean to one namespace stay deferred')
    }
    return { 'features.code_mode.direct_only_tool_namespaces': namespaces }
}
