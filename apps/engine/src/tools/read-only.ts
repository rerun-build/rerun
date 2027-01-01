import { READ_ONLY_OFF_TOOLS } from '@rerun/contracts'
import type { ToolSet } from 'ai'
import type { AgentConfig } from '../agents/types.js'
import type { RunMcpServer } from './mcp-relay.js'
import type { PooledMcp } from './mcp-pool.js'
import type { McpTool } from './mcp.js'
import { wordsOf } from './held-search.js'

// The tools of the families a read-only agent keeps that write outside its own notes. The `agent_files_`
// and the last two `brain_` ones are the Chief of Staff's, read-only on a mail set to Strict.
const WRITING_TOOLS = ['fs_write', 'fs_edit', 'shared_write', 'shared_edit', 'download', 'brain_write', 'skill_share', 'agent_files_write', 'agent_files_edit', 'brain_delete', 'brain_decide', 'browser_fill', 'task_run']

// The verbs a tool of a connected app is named after when it only reads (GITHUB_LIST_COMMITS,
// get_issue, searchMessages). The first verb of the name decides, so GMAIL_SEND_EMAIL, which has
// none of these, is held back like any name the engine cannot read.
const READING_VERBS = new Set(['get', 'list', 'search', 'read', 'fetch', 'find', 'query', 'retrieve', 'describe', 'view', 'show', 'count', 'lookup', 'check', 'download', 'export', 'browse', 'inspect', 'preview'])
// A verb that is never the name of what is read: anywhere in the name it holds the action back, so
// previewDeployment-delete does not pass for a preview.
const STRONG_WRITING_VERBS = new Set(['delete', 'remove', 'destroy', 'drop', 'purge', 'erase', 'revoke', 'redeploy', 'send', 'create', 'add', 'insert', 'upsert', 'write', 'execute'])
const WRITING_VERBS = new Set(['send', 'create', 'add', 'update', 'edit', 'set', 'delete', 'remove', 'post', 'put', 'patch', 'write', 'insert', 'upsert', 'move', 'copy', 'upload', 'reply', 'forward', 'archive', 'merge', 'close', 'open', 'publish', 'schedule', 'cancel', 'invite', 'share', 'star', 'unstar', 'mark', 'modify', 'replace', 'rename', 'run', 'execute', 'trigger', 'start', 'stop', 'apply', 'approve', 'assign', 'submit', 'save', 'import', 'sync', 'enable', 'disable', 'install', 'uninstall', 'restore', 'transfer', 'pay', 'charge', 'refund', 'book', 'subscribe', 'unsubscribe', 'follow', 'unfollow', 'like', 'comment', 'react', 'pin', 'unpin', 'lock', 'unlock', 'fork', 'push', 'dispatch', 'deploy', 'generate', 'make', 'do'])

// Read-only holds over whatever the switches say: a family it turns off stays off.
export function runToolsConfig(config: AgentConfig): AgentConfig {
    if (!config.readOnly) return config
    const tools = { ...config.tools }
    for (const family of READ_ONLY_OFF_TOOLS) if (family !== 'self') tools[family] = false
    return { ...config, tools, selfImprovement: { ...config.selfImprovement, enabled: false } }
}

export function isWritingTool(name: string): boolean {
    return WRITING_TOOLS.includes(name)
}

export function withoutWritingTools(tools: ToolSet): void {
    for (const name of WRITING_TOOLS) delete tools[name]
}

// A server's own annotation decides when it gives one; the name otherwise.
export function mcpToolReads(tool: Pick<McpTool, 'name' | 'annotations'>): boolean {
    const hints = tool.annotations
    if (hints?.destructiveHint === true || hints?.readOnlyHint === false) return false
    if (hints?.readOnlyHint === true) return true
    const words = wordsOf(tool.name)
    if (words.some(word => STRONG_WRITING_VERBS.has(word))) return false
    for (const word of words) {
        if (READING_VERBS.has(word)) return true
        if (WRITING_VERBS.has(word)) return false
    }
    return false
}

// The same connection, answering only what reads: listed tools and calls alike.
export function readingMcp(server: PooledMcp): PooledMcp {
    const tools = server.tools.filter(mcpToolReads)
    const allowed = new Set(tools.map(tool => tool.name))
    return {
        ...server,
        tools,
        call: (name, args, options) => (allowed.has(name) ? server.call(name, args, options) : Promise.reject(new Error(`${name} is not available to a read-only coworker`))),
    }
}

// A server the engine cannot relay is dialed by the CLI itself, with no list of tools the engine can
// hold it to: a read-only run goes without it.
export function readingRunServers(servers: RunMcpServer[]): RunMcpServer[] {
    return servers.flatMap(server => (server.relay ? [{ ...server, relay: readingMcp(server.relay) }] : []))
}
