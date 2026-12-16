import { isRecord } from '@rerun/contracts'
import { parseJsonOr } from '../lib/json.js'
import type { AcpContentBlock, AcpStopReason, AcpToolCall, AcpTurnUsage } from './acp/client.js'
import type { LanguageModelV3 } from './opencode.js'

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
// `toolSummary` argument of its own to every call: the tool never sees it, nor does the chat.
export function agyToolCall(call: Pick<AcpToolCall, 'name' | 'title' | 'rawInput'>, serverNames: readonly string[]): { toolName: string; input: Record<string, unknown> } {
    const raw = isRecord(call.rawInput) ? call.rawInput : {}
    const input = Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'toolSummary'))
    const lazyTool = typeof raw.ServerName === 'string' && typeof raw.ToolName === 'string'
    if (lazyTool && (call.name === 'call_mcp_tool' || call.title?.startsWith('MCP Tool '))) {
        return { toolName: `mcp__${raw.ServerName}__${raw.ToolName}`, input: isRecord(raw.Arguments) ? raw.Arguments : {} }
    }
    const name = call.name ?? call.title?.replace(/^Run /, '') ?? 'tool'
    const server = [...serverNames].sort((a, b) => b.length - a.length).find(candidate => name.startsWith(`mcp_${candidate}_`))
    if (server) return { toolName: `mcp__${server}__${name.slice(server.length + 5)}`, input }
    return { toolName: name, input }
}

// An MCP tool of a client server, run by Rerun's bridge or relays: the only calls Rerun approves.
export function isClientMcpCall(call: Pick<AcpToolCall, 'name' | 'title'>): boolean {
    const name = call.name ?? ''
    return name.startsWith('mcp_') || name === 'call_mcp_tool' || !!call.title?.startsWith('Run mcp_') || !!call.title?.startsWith('MCP Tool ')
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
