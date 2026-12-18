import { MCP_TOOLS_KEPT, type McpServerStatus, type McpToolSummary } from '@rerun/contracts'
import type { AgentMcpServer } from '../vault/runtime.js'
import { isAuthError } from './mcp-auth.js'
import { probeMcp, type McpProbe, type McpProbedTool, type McpSpawn } from './mcp.js'
import { mcpToolReads } from './read-only.js'

// Long enough for an `npx` stdio server already in the npm cache, short enough for a panel waiting on it.
export const MCP_STATUS_TIMEOUT_MS = 15_000

export function classifyProbe(name: string, probe: McpProbe): McpServerStatus {
    if (probe.ok) return { name, status: 'connected', transport: probe.transport, toolCount: probe.toolNames.length, tools: probe.tools.slice(0, MCP_TOOLS_KEPT).map(toolSummary) }
    return { name, status: isAuthError(probe.error) ? 'needs_auth' : 'error', transport: probe.transport, toolCount: 0, error: probe.error }
}

function toolSummary(tool: McpProbedTool): McpToolSummary {
    const title = tool.title ?? tool.annotations?.title
    return { name: tool.name.slice(0, 200), ...(title ? { title: title.slice(0, 200) } : {}), reads: mcpToolReads(tool) }
}

export async function probeMcpStatuses(agentId: string, servers: AgentMcpServer[], env: Record<string, string>, spawn: McpSpawn): Promise<McpServerStatus[]> {
    return Promise.all(servers.map(async server => classifyProbe(server.name, await probeMcp(agentId, server, env, { spawn, timeoutMs: MCP_STATUS_TIMEOUT_MS }))))
}
