// Codex on a linked computer runs without a terminal to answer it, so an MCP tool that wants its own
// approval fails there ("requires approval, but approval policy is never"). The approval moves to the
// chat: the same command, carrying Codex's own setting that approves that one tool, goes on a card.
// Formats read on Codex 0.171: `mcp: server/tool (failed)` then the error line, or a `--json` item.

export type CodexMcpRefusal = { server: string; tool: string }

// `codex exec` (or its alias `codex e`), the only form the note can tell how to change.
const CODEX_COMMAND = /(?:^|[\s;&|(/\\])codex(?:\.exe)?\s+(?:exec|e)\b/i
const NEEDS_APPROVAL = /MCP tool call requires approval|user rejected MCP tool call/i
const FAILED_CALL = /^mcp: ([^\s/]+)\/(\S+) \(failed\)$/
// A TOML bare key: written without quotes in `-c`, it passes the same way in zsh, bash and PowerShell.
const BARE_KEY = /^[A-Za-z0-9_-]+$/

function jsonRefusal(line: string): CodexMcpRefusal | null {
    if (!line.startsWith('{') || !line.includes('mcp_tool_call')) return null
    try {
        const item = (JSON.parse(line) as { item?: { type?: unknown; server?: unknown; tool?: unknown; status?: unknown; error?: { message?: unknown } | null } }).item
        if (item?.type !== 'mcp_tool_call' || item.status !== 'failed' || typeof item.server !== 'string' || typeof item.tool !== 'string') return null
        return typeof item.error?.message === 'string' && NEEDS_APPROVAL.test(item.error.message) ? { server: item.server, tool: item.tool } : null
    } catch {
        return null
    }
}

export function codexMcpRefusals(command: string, output: string): CodexMcpRefusal[] {
    if (!CODEX_COMMAND.test(command) || !NEEDS_APPROVAL.test(output)) return []
    const lines = output.split(/\r?\n/).map(line => line.trim())
    const found = new Map<string, CodexMcpRefusal>()
    lines.forEach((line, index) => {
        const failed = FAILED_CALL.exec(line)
        const refusal = failed && NEEDS_APPROVAL.test(lines[index + 1] ?? '') ? { server: failed[1]!, tool: failed[2]! } : jsonRefusal(line)
        if (refusal) found.set(`${refusal.server}/${refusal.tool}`, refusal)
    })
    return [...found.values()]
}

const approvalKey = ({ server, tool }: CodexMcpRefusal) => `mcp_servers.${server}.tools.${tool}.approval_mode`
const isBare = ({ server, tool }: CodexMcpRefusal) => BARE_KEY.test(server) && BARE_KEY.test(tool)

// Only bare names are written into the note: anything else came from the output and could read as an instruction.
export function codexMcpApprovalNote(handle: string, command: string, refusals: CodexMcpRefusal[]): string {
    const names = refusals.every(isBare) ? refusals.map(({ server, tool }) => `${server}.${tool}`).join(', ') : null
    const head = `Codex on #${handle} did not run ${names ? `the MCP tool ${names}` : 'an MCP tool'}: it asks for an approval nobody can give on that computer.`
    // Already approved on the command and still refused: asking for the same card again would loop.
    if (!names || refusals.some(refusal => command.includes(approvalKey(refusal)))) return `${head} Tell the user to approve it in Codex on #${handle}, then ask to run it again.`
    const flags = refusals.map(refusal => `-c ${approvalKey(refusal)}=approve`).join(' ')
    return `${head} Ask the user here instead: call request_computer_access with computer "#${handle}", commands [the same codex command with \`${flags}\` added right after \`codex exec\`], the same cwd, and a reason naming ${names}; then end your turn. Once approved, run that exact command. Never add this approval without the user's yes.`
}
