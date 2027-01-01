import { posix } from 'node:path'
import type { UntrustedSource } from '@rerun/contracts'
import { ENGINE_FILES_DIR } from '../files/store.js'
import { savedResultToolName, TOOL_RESULTS_DIR } from '../tools/builtin/tool-result-file.js'
import { PAGES_DIR } from '../tools/builtin/page-file.js'

export type UntrustedSourceOf = (toolName: string, input?: unknown) => UntrustedSource | null

const WEB_TOOLS = new Set(['web_fetch', 'web_search', 'browser_navigate', 'browser_read_fields', 'browser_fill', 'task_run', 'api_request'])
// A tool the CLI relay names `mcp__<server>__<tool>` comes from that server.
const RELAYED_MCP = /^mcp__(.+?)__/
// The tools that read the files of a workspace, its own or, for the Chief of Staff, a coworker's.
const FILE_READS = new Set(['fs_read', 'agent_files_read'])
const FILE_SEARCHES = new Set(['fs_search', 'agent_files_search'])

// The path as the file system reaches it, from the root of the workspace: `notes/../.rerun/pages/a` is
// `.rerun/pages/a`. A path that leaves the workspace and comes back (`../workspace/…`, the absolute path)
// keeps what follows the first `agents/<id>/workspace`, or else the first `workspace` folder: the data
// dir's own `.rerun` (`~/.rerun`) holds no saved page, and a `.rerun` further down is inside one.
function workspacePathOf(input: unknown): string {
    const path = (input as { path?: unknown } | null | undefined)?.path
    if (typeof path !== 'string') return ''
    const segments = posix.normalize(path).split('/').filter(Boolean)
    if (!path.startsWith('/') && segments[0] !== '..') return segments.join('/')
    const agentWorkspace = segments.findIndex((segment, i) => segment === 'workspace' && segments[i - 2] === 'agents')
    const root = agentWorkspace >= 0 ? agentWorkspace : segments.indexOf('workspace')
    return root >= 0 ? segments.slice(root + 1).join('/') : ''
}

const isUnder = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`)

// Where the text a tool returns was written, when it was written outside the workspace; null for the
// workspace's own files, memory, databases and every tool of the product. `mcpServers` maps each MCP
// tool of the run to its server.
export function untrustedSourceOf(mcpServers: ReadonlyMap<string, string> = new Map()): UntrustedSourceOf {
    const sourceOf: UntrustedSourceOf = (toolName, input) => {
        if (WEB_TOOLS.has(toolName)) return 'web'
        const server = mcpServers.get(toolName) ?? toolName.match(RELAYED_MCP)?.[1]
        if (server) return `mcp:${server}`
        // A search from above the engine's files skips them (files/store.ts); one inside reads saved pages and results.
        if (FILE_SEARCHES.has(toolName)) return isUnder(workspacePathOf(input), ENGINE_FILES_DIR) ? 'web' : null
        if (!FILE_READS.has(toolName)) return null
        const path = workspacePathOf(input)
        if (isUnder(path, PAGES_DIR)) return 'web'
        // A result cut and saved is read back as what wrote it.
        const savedBy = path.startsWith(`${TOOL_RESULTS_DIR}/`) ? savedResultToolName(path.slice(TOOL_RESULTS_DIR.length + 1)) : null
        return savedBy ? sourceOf(savedBy) : null
    }
    return sourceOf
}
