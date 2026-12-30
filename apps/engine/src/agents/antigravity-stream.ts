import { isRecord } from '@rerun/contracts'
import type { AcpToolCall } from './acp/client.js'

// `agy` names an eager tool of a client server `mcp_<server>_<tool>`, and a lazy one goes through its
// `call_mcp_tool` with `{ ServerName, ToolName, Arguments }`. Both are written back the way Claude names
// them (`mcp__<server>__<tool>`), which every reader of the engine already takes apart. It adds a
// `toolSummary` argument of its own to every call: the tool never sees it, nor does the chat. In some
// sessions it puts 8 hex characters before the name of a tool of Rerun's server (`mcp_rerun_aaca1482_fs_list`,
// 1.5.32): a name that only exists that way among `bridgeTools` is written back without them. A server
// agy knows by a short name (`acpServerNames` of acp/mcp-servers.ts) is written back under its own, read from `realNames`.
export function agyToolCall(
    call: Pick<AcpToolCall, 'name' | 'title' | 'rawInput'>,
    serverNames: readonly string[],
    bridgeTools: ReadonlySet<string> = new Set(),
    realNames: ReadonlyMap<string, string> = new Map(),
): { toolName: string; input: Record<string, unknown> } {
    const raw = isRecord(call.rawInput) ? call.rawInput : {}
    const input = Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'toolSummary'))
    const lazyTool = typeof raw.ServerName === 'string' && typeof raw.ToolName === 'string'
    if (lazyTool && (call.name === 'call_mcp_tool' || call.title?.startsWith('MCP Tool '))) {
        const server = realNames.get(raw.ServerName as string) ?? raw.ServerName
        return { toolName: `mcp__${server}__${raw.ToolName}`, input: isRecord(raw.Arguments) ? raw.Arguments : {} }
    }
    const name = call.name ?? call.title?.replace(/^Run /, '') ?? 'tool'
    const server = [...serverNames].sort((a, b) => b.length - a.length).find(candidate => name.startsWith(`mcp_${candidate}_`))
    if (server) return { toolName: `mcp__${realNames.get(server) ?? server}__${unprefixed(name.slice(server.length + 5), bridgeTools)}`, input }
    return { toolName: name, input }
}

function unprefixed(tool: string, bridgeTools: ReadonlySet<string>): string {
    if (bridgeTools.has(tool)) return tool
    const bare = /^[0-9a-f]{8}_(.+)$/.exec(tool)?.[1]
    return bare && bridgeTools.has(bare) ? bare : tool
}

// An MCP tool of a client server, run by Rerun's bridge or relays: the only calls Rerun approves.
export function isClientMcpCall(call: Pick<AcpToolCall, 'name' | 'title'>): boolean {
    const name = call.name ?? ''
    return name.startsWith('mcp_') || name === 'call_mcp_tool' || !!call.title?.startsWith('Run mcp_') || !!call.title?.startsWith('MCP Tool ')
}

// Antigravity's own `read_file`, the one tool of the `rerun` agent. Every request measured on 1.5.32
// names it; its kind is a precaution in case one comes without the name.
export function isAgyFileRead(call: Pick<AcpToolCall, 'name' | 'kind'>): boolean {
    return call.name === 'read_file' || call.kind === 'read'
}

// --- What Antigravity says when it does not run a turn -------------------------------------------

// Antigravity reports most failures as the text of the turn, often after a `⚠ `, then ends it as if
// it went well (1.5.32; OpenBot and T3 Code read them the same way). A message that opens on one of
// these is held back until the turn ends, then read. Only its first piece is known then: a code that ends
// it is held too, and goes out as an answer if a sentence follows.
const FAILURE_OPENING = /^\s*(?:⚠\s*|(?:PERMISSION_DENIED|API error)\s*(?:$|[:(])|This service has been disabled in this account|Usage Limit Reached|Agent execution (?:terminated|error)|Eligibility check failed|Verification required|Please verify your account|RESOURCE_EXHAUSTED|(?:Individual|Third-party) quota reached|Authentication expired|MODEL_CAPACITY_EX)/u

export function opensLikeAFailure(text: string): boolean {
    return FAILURE_OPENING.test(text)
}

export type AgyFailure =
    | { kind: 'quota'; resetsInMs: number | null }
    | { kind: 'verify'; url: string | null }
    | { kind: 'suspended' }
    | { kind: 'capacity' }
    | { kind: 'auth' }
    | { kind: 'blocked' }
    | { kind: 'other'; text: string }

const DURATION_UNITS: Record<string, number> = { ns: 1e-6, us: 1e-3, µs: 1e-3, μs: 1e-3, ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

// "Resets in 4m42s", Go's way of writing a duration.
function goDurationMs(text: string): number | null {
    const parts = [...text.matchAll(/(?<!\d)(\d+(?:\.\d+)?)(ns|us|µs|μs|ms|h|m|s)/gu)]
    if (!parts.length) return null
    return Math.round(parts.reduce((total, [, value, unit]) => total + Number(value) * (DURATION_UNITS[unit!] ?? 0), 0))
}

const VERIFY_LINK = /https:\/\/accounts\.google\.com\/[^\s"'<>)]+/

// Google's 403 to an account it turned Antigravity off for. Its sentence is the same everywhere it was
// reported (antigravity-cli#2326), what comes before it is not: "PERMISSION_DENIED (code 403): …".
const SUSPENDED = /service has been disabled in this account for violation of terms of service|\btos_violation\b/i

export function saysSuspended(text: string): boolean {
    return SUSPENDED.test(text)
}

// What a held-back message says, or null when it was an answer after all.
export function agyFailureOf(text: string): AgyFailure | null {
    if (/usage limit reached|(?:individual|third-party) quota reached/i.test(text)) {
        const resets = /\bresets? in ((?:\d+(?:\.\d+)?(?:ns|us|µs|μs|ms|h|m|s))+)/iu.exec(text)?.[1]
        return { kind: 'quota', resetsInMs: resets ? goDurationMs(resets) : null }
    }
    // Before the check of an account: a suspended one may fail its eligibility check too.
    if (saysSuspended(text)) return { kind: 'suspended' }
    if (/eligibility check failed|VALIDATION_REQUIRED|verification required|verify your account/i.test(text)) return { kind: 'verify', url: VERIFY_LINK.exec(text)?.[0] ?? null }
    if (/MODEL_CAPACITY_EX(?:HAUSTED|CEEDED)|no capacity available for model/i.test(text)) return { kind: 'capacity' }
    if (/authentication expired|invalid authentication credentials|please log back in/i.test(text)) return { kind: 'auth' }
    // A 429 with room left in the plan is Google turning the request down, not a limit to wait for.
    if (/RESOURCE_EXHAUSTED|\b429\b/.test(text)) return { kind: 'blocked' }
    // Only Antigravity's own words: a `⚠` alone opens an answer as well (a warning the model writes).
    if (/^\s*(?:⚠\s*API error|(?:⚠\s*)?(?:Agent execution (?:terminated|error)|Agent connection was lost|API error\s*:|PERMISSION_DENIED(?:\s*\(code \d+\))?\s*:))/u.test(text)) return { kind: 'other', text: text.replace(/^\s*⚠\s*/u, '').trim() }
    return null
}
