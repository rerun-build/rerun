import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { clipOnWord } from '@rerun/contracts'
import { mcpToolNameFor, modelReadyMcpTool, type McpTool } from './mcp.js'
import { toolPayloadChars } from './payload.js'
import { SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT, rankTools } from './held-search.js'

// Above this, an agent's MCP tools are no longer sent to the model: it is told which servers it has,
// finds the tools it needs with a search, reads the schema of the ones it runs by asking for them by
// name, and runs them through one generic call. The list of tools it is sent then never changes, so
// a search costs no prompt cache.
// About 10k tokens, so an agent with one small server keeps its tools in the list and pays no search step.
export const MCP_EAGER_PAYLOAD_CHARS = 40_000

export const MCP_SEARCH_TOOL = 'mcp_search'
// The one tool every held-back tool is run through, see `mcp-wire.ts`.
export const MCP_CALL_TOOL = 'mcp_call'
const SERVER_LISTING_CAP = 200
const ONE_LINE_CHARS = 200

// `description` and `inputSchema` are the ones the model would get with the tool in its list.
export type McpCatalogEntry = { name: string; server: string; tool: string; description: string; inputSchema: McpTool['inputSchema'] }
export type McpSearch = { query?: string; server?: string; limit?: number }
export type McpSearchResult = { matches: McpCatalogEntry[]; total: number; named: McpCatalogEntry[] }

export function mcpToolsAreDeferred(mcpTools: ToolSet): boolean {
    return toolPayloadChars(mcpTools) > MCP_EAGER_PAYLOAD_CHARS
}

// One entry per tool under the name the loop registers it. Two servers whose tools end up with the
// same name leave one entry, the last, as they leave one tool in the set.
export function mcpToolCatalog(servers: Array<{ name: string; tools: McpTool[] }>): McpCatalogEntry[] {
    const byName = new Map<string, McpCatalogEntry>()
    for (const server of servers) {
        for (const tool of server.tools) {
            const name = mcpToolNameFor(undefined, server.name, tool.name)
            const ready = modelReadyMcpTool(server.name, tool)
            byName.set(name, { name, server: server.name, tool: tool.name, description: ready.description ?? '', inputSchema: ready.inputSchema })
        }
    }
    return [...byName.values()]
}

export function mcpServerTools(catalog: McpCatalogEntry[], server: string): McpCatalogEntry[] {
    const wanted = server.trim().toLowerCase()
    return catalog.filter(entry => entry.server.toLowerCase() === wanted)
}

// Searched as `rankTools` ranks them, a tool also answering to the name it has on its server.
export function searchMcpTools(catalog: McpCatalogEntry[], { query = '', server, limit }: McpSearch): McpSearchResult {
    const scoped = server?.trim() ? mcpServerTools(catalog, server) : catalog
    return rankTools(scoped, query, limit, entry => entry.tool)
}

export function mcpServerToolCounts(catalog: McpCatalogEntry[]): Map<string, number> {
    const counts = new Map<string, number>()
    for (const entry of catalog) counts.set(entry.server, (counts.get(entry.server) ?? 0) + 1)
    return counts
}

function firstLineOf(description: string): string {
    return clipOnWord(description.trim().split('\n')[0]?.trim() ?? '', ONE_LINE_CHARS)
}

function serversLine(catalog: McpCatalogEntry[]): string {
    return [...mcpServerToolCounts(catalog)].map(([server, count]) => `${server} (${count} tools)`).join(', ')
}

export function mcpSearchTool(catalog: McpCatalogEntry[]): ToolSet {
    return {
        [MCP_SEARCH_TOOL]: tool({
            description: `Find the tools of your connected MCP servers. They are not in your tool list. Give a few words of what you need, with the server name when you know it, and you get the name and a one-line description of the tools found. Give exact tool names, several at once, and you get their full description and input schema: do it for the tools you will run. Run one with ${MCP_CALL_TOOL}. Give a server alone to list the names of its tools.`,
            inputSchema: z.object({
                query: z.string().optional().describe('Words for the action you need ("create issue", "list channel messages"), or exact tool names.'),
                server: z.string().optional().describe('Name of a connected MCP server, to search or list only its tools.'),
                limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).optional().describe(`How many tools to return at most, ${SEARCH_DEFAULT_LIMIT} by default.`),
            }),
            execute: async ({ query, server, limit }) => {
                const scoped = server?.trim() ? mcpServerTools(catalog, server) : catalog
                if (server?.trim() && scoped.length === 0) return { tools: [], note: `No connected server is named "${server.trim()}". Your servers: ${serversLine(catalog)}.` }
                if (!query?.trim()) {
                    if (!server?.trim()) return { tools: [], note: `Give a query, or a server to list its tools. Your servers: ${serversLine(catalog)}.` }
                    const names = scoped.map(entry => entry.name)
                    return {
                        names: names.slice(0, SERVER_LISTING_CAP),
                        total: names.length,
                        note: `Names only: call ${MCP_SEARCH_TOOL} again with the exact names of the ones you need to get their input schema.`,
                    }
                }
                const { matches, total, named } = searchMcpTools(catalog, { query, server, limit })
                if (matches.length === 0) return { tools: [], note: `No tool matches these words. Try other words, or list a server's tools. Your servers: ${serversLine(catalog)}.` }
                // A schema weighs kilobytes and stays in the conversation for every later step: only the tools asked for by name carry one.
                const tools = matches.map(match => (named.includes(match) ? { name: match.name, description: match.description, inputSchema: match.inputSchema } : { name: match.name, description: firstLineOf(match.description) }))
                const notes = [
                    ...(named.length < matches.length ? [`One-line descriptions only: call ${MCP_SEARCH_TOOL} again with the exact names of the tools you will run, several at once, to get their input schemas.`] : []),
                    ...(total > matches.length ? [`${total - matches.length} more match: narrow the query or raise the limit to get them.`] : []),
                ]
                return { tools, total, ...(notes.length > 0 ? { note: notes.join(' ') } : {}) }
            },
        }),
    }
}
