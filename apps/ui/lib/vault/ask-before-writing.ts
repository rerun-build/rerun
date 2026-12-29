import type { McpServer } from '@rerun/contracts'

// "Ask before posting" of a Vault entry: every entry with an MCP server has it, on while one of its
// servers asks. An entry with none (a secret, an app reached without MCP) has no such setting.
export function askBeforeWritingOf(entry: { mcpServers: Pick<McpServer, 'askBeforeWriting'>[] }): { askBeforeWriting?: boolean } {
    return entry.mcpServers.length > 0 ? { askBeforeWriting: entry.mcpServers.some(server => server.askBeforeWriting === true) } : {}
}
