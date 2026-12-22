import { logger } from '../../lib/logger.js'
import { resolveTransport } from '../../tools/mcp.js'
import type { RunMcpServer } from '../../tools/mcp-relay.js'
import { BRIDGE_SERVER_NAME } from '../types.js'
import type { AcpMcpServer } from './client.js'

// agy names a tool of a client server `mcp_<server>_<tool>` and drops one past 64 characters: it stays
// listed without parameters and every call to it is refused, "tool … is not enabled for server …"
// (1.5.32, RER-1366). A server whose longest tool would not fit goes to agy under the initials of its
// name, cut to what is left: `google-search-console` is `gsc`.
const ACP_TOOL_NAME_MAX = 64

function serverShortName(name: string, toolNames: readonly string[]): string {
    const room = ACP_TOOL_NAME_MAX - 'mcp__'.length - Math.max(0, ...toolNames.map(tool => tool.length))
    if (name.length <= room || room < 1) return name
    const initials = name
        .split(/[-_]+/)
        .filter(Boolean)
        .map(part => part[0])
        .join('')
    return initials.slice(0, room) || name
}

// The short name agy is given for each server whose tools would not fit under its own, keyed by its
// own. Only a server whose `tools` are known can be renamed; every name stays taken. Two short names,
// or a short name and another server's own, are told apart by a number in place of their end. The run
// and `mcp_status` both name the list here, so the model is told the names agy was given.
export function acpServerNames(servers: readonly { name: string; tools?: readonly string[] }[]): Map<string, string> {
    const names = new Map<string, string>()
    const taken = new Set([BRIDGE_SERVER_NAME, ...servers.map(server => server.name)])
    for (const server of servers) {
        if (!server.tools || server.name === BRIDGE_SERVER_NAME) continue
        const short = serverShortName(server.name, server.tools)
        if (short === server.name) continue
        let name = short
        for (let n = 2; taken.has(name); n++) name = `${short.slice(0, Math.max(0, short.length - String(n).length))}${n}`
        taken.add(name)
        names.set(server.name, name)
    }
    return names
}

// The instructions name every server by its own name: a call_mcp_tool that sends it to a server agy
// knows by its short name is refused, "tool … is not enabled for server …" (RER-1593).
export function acpServerAliasNote(names: ReadonlyMap<string, string>): string {
    if (names.size === 0) return ''
    const aliases = [...names].map(([own, short]) => `${own} is ${short}`).join(', ')
    return `Some of your MCP servers go by a shorter name in your tool list and in call_mcp_tool: ${aliases}. Pass that short name as the server of call_mcp_tool, even where these instructions name the server by its own name.`
}

const headersOf = (headers: Record<string, string> | undefined) => Object.entries(headers ?? {}).map(([name, value]) => ({ name, value }))

// The coworker's servers as an ACP CLI takes them (Antigravity's rules, which Kimi shares): over HTTP
// (a relay of the engine, or the server's own address), or started by the CLI itself. It has no SSE
// transport: an SSE server it would dial is left out rather than mangled, as with Codex.
export function acpMcpServers(servers: RunMcpServer[], names: ReadonlyMap<string, string> = acpRelayNames(servers)): AcpMcpServer[] {
    return servers.flatMap((server): AcpMcpServer[] => {
        if (server.name === BRIDGE_SERVER_NAME) return []
        if (server.relayHttp) return [{ type: 'http', name: names.get(server.name) ?? server.name, url: server.relayHttp.url, headers: [{ name: 'Authorization', value: `Bearer ${server.relayHttp.bearerToken}` }] }]
        if (server.runsOn) return []
        const kind = resolveTransport(server)
        if (kind === 'http' && server.url) return [{ type: 'http', name: server.name, url: server.url, headers: headersOf(server.headers) }]
        if (kind === 'stdio' && server.command) return [{ name: server.name, command: server.command, args: server.args ?? [], env: headersOf(server.env) }]
        return []
    })
}

// Only a relay's tools are known before the session opens: only a relayed server can be renamed.
export function acpRelayNames(servers: RunMcpServer[]): Map<string, string> {
    const relayed = servers.map(server => ({ name: server.name, tools: server.relayHttp && server.relay && server.name !== BRIDGE_SERVER_NAME ? server.relay.tools.map(tool => tool.name) : undefined }))
    const names = acpServerNames(relayed)
    for (const server of relayed) {
        const name = names.get(server.name) ?? server.name
        const unreachable = server.tools?.filter(tool => `mcp_${name}_${tool}`.length > ACP_TOOL_NAME_MAX) ?? []
        if (unreachable.length) logger.warn({ server: server.name, tools: unreachable }, 'acp: tool names too long for the CLI, their calls will be refused')
    }
    return names
}
