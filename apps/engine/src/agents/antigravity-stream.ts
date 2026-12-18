import { isRecord } from '@rerun/contracts'
import { parseJsonOr } from '../lib/json.js'
import type { AcpContentBlock, AcpStopReason, AcpToolCall, AcpTurnUsage } from './acp/client.js'
import type { LanguageModelV3 } from './opencode.js'
import { BRIDGE_SERVER_NAME } from './types.js'

export type CallOptions = Parameters<LanguageModelV3['doStream']>[0]
type StreamResult = Awaited<ReturnType<LanguageModelV3['doStream']>>
export type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never
export type Prompt = CallOptions['prompt']
type PromptMessage = Prompt[number]
type Usage = Extract<StreamPart, { type: 'finish' }>['usage']
type FinishReason = Extract<StreamPart, { type: 'finish' }>['finishReason']

// `agy` names an eager tool of a client server `mcp_<server>_<tool>`, and a lazy one goes through its
// `call_mcp_tool` with `{ ServerName, ToolName, Arguments }`. Both are written back the way Claude names
// them (`mcp__<server>__<tool>`), which every reader of the engine already takes apart. It adds a
// `toolSummary` argument of its own to every call: the tool never sees it, nor does the chat. In some
// sessions it puts 8 hex characters before the name of a tool of Rerun's server (`mcp_rerun_aaca1482_fs_list`,
// 1.5.32): a name that only exists that way among `bridgeTools` is written back without them. A server
// agy knows by a short name (`agyServerName`) is written back under its own, read from `realNames`.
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

// agy names a tool of a client server `mcp_<server>_<tool>` and drops one past 64 characters: it stays
// listed without parameters and every call to it is refused, "tool … is not enabled for server …"
// (1.5.32, RER-1366). A server whose longest tool would not fit goes to agy under the initials of its
// name, cut to what is left: `google-search-console` is `gsc`.
export const AGY_TOOL_NAME_MAX = 64

function agyServerName(name: string, toolNames: readonly string[]): string {
    const room = AGY_TOOL_NAME_MAX - 'mcp__'.length - Math.max(0, ...toolNames.map(tool => tool.length))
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
export function agyServerNames(servers: readonly { name: string; tools?: readonly string[] }[]): Map<string, string> {
    const names = new Map<string, string>()
    const taken = new Set([BRIDGE_SERVER_NAME, ...servers.map(server => server.name)])
    for (const server of servers) {
        if (!server.tools || server.name === BRIDGE_SERVER_NAME) continue
        const short = agyServerName(server.name, server.tools)
        if (short === server.name) continue
        let name = short
        for (let n = 2; taken.has(name); n++) name = `${short.slice(0, Math.max(0, short.length - String(n).length))}${n}`
        taken.add(name)
        names.set(server.name, name)
    }
    return names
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

function blockText(block: AcpContentBlock | undefined): string {
    if (!block) return ''
    if (block.type === 'text' && typeof block.text === 'string') return block.text
    if (block.type === 'image') return '[image]'
    return ''
}

// What a finished call answered, as the chat and the history keep it: the JSON a Rerun tool returned
// when it returned JSON, its text otherwise.
export function agyToolResult(call: Pick<AcpToolCall, 'rawOutput' | 'content'>): unknown {
    const text = typeof call.rawOutput === 'string' ? call.rawOutput : (call.content ?? []).map(part => blockText(part.content)).join('\n')
    if (!text && call.rawOutput !== undefined && typeof call.rawOutput !== 'string') return call.rawOutput
    const parsed = parseJsonOr(text, undefined)
    return parsed === undefined || parsed === null ? text : parsed
}

// The usage `session/prompt` reports covers every model call of the turn. Its `inputTokens` leaves the
// cache reads out and its `outputTokens` holds the thoughts already (1.5.32).
export function agyUsage(usage: AcpTurnUsage | undefined): Usage {
    const fresh = usage?.inputTokens
    const cacheRead = usage?.cachedReadTokens
    const cacheWrite = usage?.cachedWriteTokens
    const output = usage?.outputTokens
    const thought = usage?.thoughtTokens
    return {
        inputTokens: { total: fresh === undefined ? undefined : fresh + (cacheRead ?? 0) + (cacheWrite ?? 0), noCache: fresh, cacheRead, cacheWrite },
        outputTokens: { total: output, text: output === undefined ? undefined : output - (thought ?? 0), reasoning: thought },
        raw: usage as Usage['raw'],
    }
}

export function agyFinishReason(stopReason: AcpStopReason): FinishReason {
    if (stopReason === 'end_turn') return { unified: 'stop', raw: stopReason }
    if (stopReason === 'max_tokens' || stopReason === 'max_turn_requests') return { unified: 'length', raw: stopReason }
    return { unified: 'other', raw: stopReason }
}

// --- The prompt --------------------------------------------------------------------------------

type ImageBlock = { type: 'image'; data: string; mimeType: string }

function base64Of(data: unknown): string | null {
    if (typeof data === 'string') return data.startsWith('data:') ? (data.split(',')[1] ?? null) : data
    if (data instanceof Uint8Array) return Buffer.from(data).toString('base64')
    return null
}

function imageOf(part: { type: string; mediaType?: string; data?: unknown }): ImageBlock | null {
    if (part.type !== 'file' || !part.mediaType?.startsWith('image/')) return null
    const data = base64Of(part.data)
    return data ? { type: 'image', data, mimeType: part.mediaType } : null
}

const TOOL_RESULT_HISTORY_CHARS = 2_000

function historyLine(message: PromptMessage): string | null {
    if (message.role === 'system') return null
    if (message.role === 'user') {
        const text = message.content.map(part => (part.type === 'text' ? part.text : imageOf(part) ? '[image]' : '')).join('\n').trim()
        return text ? `User: ${text}` : null
    }
    if (message.role === 'assistant') {
        const lines = message.content.flatMap(part => {
            if (part.type === 'text') return part.text.trim() ? [`Assistant: ${part.text.trim()}`] : []
            if (part.type === 'tool-call') return [`[Tool call: ${part.toolName}(${JSON.stringify(part.input ?? {})})]`]
            if (part.type === 'tool-result') return [`[Tool result of ${part.toolName}: ${resultText(part.output)}]`]
            return []
        })
        return lines.length ? lines.join('\n') : null
    }
    const results = message.content.flatMap(part => (part.type === 'tool-result' ? [`[Tool result of ${part.toolName}: ${resultText(part.output)}]`] : []))
    return results.length ? results.join('\n') : null
}

function resultText(output: unknown): string {
    const value = isRecord(output) && 'value' in output ? output.value : output
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    return text.length > TOOL_RESULT_HISTORY_CHARS ? `${text.slice(0, TOOL_RESULT_HISTORY_CHARS)}…` : text
}

function lastUserIndex(prompt: Prompt): number {
    for (let i = prompt.length - 1; i >= 0; i--) if (prompt[i]!.role === 'user') return i
    return -1
}

export const HISTORY_HEADER = 'The conversation so far, before the message you answer now. The tool calls in it are a record of what ran, not calls to make again:'

// A resumed session already holds everything before the last message: only that message goes. A new
// one gets the earlier turns as text first, since Antigravity takes no history of a client.
export function agyPromptBlocks(prompt: Prompt, resumed: boolean): Array<{ type: 'text'; text: string } | ImageBlock> {
    const last = lastUserIndex(prompt)
    const message = last >= 0 ? prompt[last]! : undefined
    const blocks: Array<{ type: 'text'; text: string } | ImageBlock> = []
    if (!resumed && last > 0) {
        const history = prompt.slice(0, last).map(historyLine).filter((line): line is string => !!line)
        if (history.length) blocks.push({ type: 'text', text: `${HISTORY_HEADER}\n\n${history.join('\n\n')}` })
    }
    if (message?.role === 'user') {
        for (const part of message.content) {
            if (part.type === 'text' && part.text) blocks.push({ type: 'text', text: part.text })
            const image = imageOf(part)
            if (image) blocks.push(image)
        }
    }
    if (blocks.length === 0) blocks.push({ type: 'text', text: '(no message)' })
    return blocks
}

// The system messages of a call that carries its own (compaction, the curator, a vision call).
export function promptSystem(prompt: Prompt): string {
    return prompt
        .filter(message => message.role === 'system')
        .map(message => message.content)
        .join('\n\n')
}

// --- What Antigravity says when it does not run a turn -------------------------------------------

// Antigravity reports most failures as the text of the turn, often after a `⚠ `, then ends it as if
// it went well (1.5.32; OpenBot and T3 Code read them the same way). A message that opens on one of
// these is held back until the turn ends, then read.
const FAILURE_OPENING = /^\s*(?:⚠\s*|Usage Limit Reached|Agent execution (?:terminated|error)|Eligibility check failed|Verification required|Please verify your account|RESOURCE_EXHAUSTED|(?:Individual|Third-party) quota reached|Authentication expired|MODEL_CAPACITY_EX)/u

export function opensLikeAFailure(text: string): boolean {
    return FAILURE_OPENING.test(text)
}

export type AgyFailure =
    | { kind: 'quota'; resetsInMs: number | null }
    | { kind: 'verify'; url: string | null }
    | { kind: 'capacity' }
    | { kind: 'auth' }
    | { kind: 'blocked' }
    | { kind: 'other'; text: string }

const DURATION_UNITS: Record<string, number> = { ns: 1e-6, us: 1e-3, µs: 1e-3, μs: 1e-3, ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

// "Resets in 4m42s", Go's way of writing a duration.
function goDurationMs(text: string): number | null {
    const parts = [...text.matchAll(/(\d+(?:\.\d+)?)(ns|us|µs|μs|ms|h|m|s)/gu)]
    if (!parts.length) return null
    return Math.round(parts.reduce((total, [, value, unit]) => total + Number(value) * (DURATION_UNITS[unit!] ?? 0), 0))
}

const VERIFY_LINK = /https:\/\/accounts\.google\.com\/[^\s"'<>)]+/

// What a held-back message says, or null when it was an answer after all.
export function agyFailureOf(text: string): AgyFailure | null {
    if (/usage limit reached|(?:individual|third-party) quota reached/i.test(text)) {
        const resets = /\bresets? in ((?:\d+(?:\.\d+)?(?:ns|us|µs|μs|ms|h|m|s))+)/iu.exec(text)?.[1]
        return { kind: 'quota', resetsInMs: resets ? goDurationMs(resets) : null }
    }
    if (/eligibility check failed|VALIDATION_REQUIRED|verification required|verify your account/i.test(text)) return { kind: 'verify', url: VERIFY_LINK.exec(text)?.[0] ?? null }
    if (/MODEL_CAPACITY_EX(?:HAUSTED|CEEDED)|no capacity available for model/i.test(text)) return { kind: 'capacity' }
    if (/authentication expired|invalid authentication credentials|please log back in/i.test(text)) return { kind: 'auth' }
    // A 429 with room left in the plan is Google turning the request down, not a limit to wait for.
    if (/RESOURCE_EXHAUSTED|\b429\b/.test(text)) return { kind: 'blocked' }
    // Only Antigravity's own words: a `⚠` alone opens an answer as well (a warning the model writes).
    if (/^\s*(?:⚠\s*)?(?:Agent execution (?:terminated|error)|Agent connection was lost|API error)/u.test(text)) return { kind: 'other', text: text.replace(/^\s*⚠\s*/u, '').trim() }
    return null
}
