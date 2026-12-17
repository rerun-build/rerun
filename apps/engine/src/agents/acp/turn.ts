import type { ContextOccupancy } from '@rerun/contracts'
import { agyToolResult, type CallOptions, type StreamPart } from '../antigravity-stream.js'
import type { AcpToolCall, AcpUpdate } from './client.js'

// A one-shot call that wants an object (`generateObject`) is asked for it in words: a CLI over ACP takes
// no response format.
export function jsonAnswerBlock(options: CallOptions): Array<{ type: 'text'; text: string }> {
    if (options.responseFormat?.type !== 'json') return []
    const schema = options.responseFormat.schema ? ` It must match this JSON schema: ${JSON.stringify(options.responseFormat.schema)}` : ''
    return [{ type: 'text', text: `Answer with one JSON value and nothing else: no prose, no code fence.${schema}` }]
}

// What a model wrapped in a code fence anyway.
export function withoutCodeFence(text: string): string {
    const fenced = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text)
    return fenced ? fenced[1]! : text
}

type Blocks = { text?: string; reasoning?: string }
type ToolResultValue = Extract<StreamPart, { type: 'tool-result' }>['result']

// How one CLI writes its turn: the name and input of a tool call, and a message that may be one of
// its failures (held back until the turn ends, then read).
export type TurnDialect = {
    toolCall: (update: AcpToolCall) => { toolName: string; input: Record<string, unknown> }
    holdsBack: (text: string) => boolean
}

// Turns the updates of one prompt into the parts of the AI SDK stream. A turn of a CLI over ACP is one
// step to the loop: its tool calls come back already run, as with the other CLIs.
export class TurnTranslator {
    private readonly open: Blocks = {}
    // A message that opens like one of the CLI's failures, held back until the turn ends.
    private held: { messageId: string | undefined; text: string } | null = null
    private readonly answered = new Set<string>()
    private readonly calls = new Map<string, { toolName: string; done: boolean }>()
    constructor(
        private readonly emit: (part: StreamPart) => void,
        private readonly dialect: TurnDialect,
        private readonly maxTokens: number | undefined,
        private readonly onOccupancy: (occupancy: ContextOccupancy) => void,
    ) {}

    private closeText(): void {
        if (this.open.text) this.emit({ type: 'text-end', id: this.open.text })
        this.open.text = undefined
    }

    private closeReasoning(): void {
        if (this.open.reasoning) this.emit({ type: 'reasoning-end', id: this.open.reasoning })
        this.open.reasoning = undefined
    }

    closeAll(): void {
        this.closeText()
        this.closeReasoning()
    }

    private text(delta: string, messageId: string | undefined): void {
        const id = `text-${messageId ?? 'turn'}`
        this.closeReasoning()
        if (this.open.text !== id) {
            this.closeText()
            this.open.text = id
            this.emit({ type: 'text-start', id })
        }
        this.emit({ type: 'text-delta', id, delta })
    }

    private message(delta: string, messageId: string | undefined): void {
        const key = messageId ?? 'turn'
        if (this.held && this.held.messageId === messageId) {
            this.held.text += delta
            return
        }
        // Another message came after it: the held one was part of the answer, and goes out first.
        this.releaseHeld()
        if (!this.answered.has(key) && this.dialect.holdsBack(delta)) {
            this.held = { messageId, text: delta }
            return
        }
        this.answered.add(key)
        this.text(delta, messageId)
    }

    // A held message that turned out to be an answer after all goes out as one.
    private releaseHeld(): void {
        if (!this.held) return
        const { messageId, text } = this.held
        this.held = null
        this.answered.add(messageId ?? 'turn')
        this.text(text, messageId)
    }

    // What the turn ended on, when the CLI's reading of the held message says it was a failure.
    failure<Failure>(read: (text: string) => Failure | null): Failure | null {
        const failure = this.held ? read(this.held.text) : null
        if (!failure) this.releaseHeld()
        return failure
    }

    private thought(delta: string, messageId: string | undefined): void {
        this.releaseHeld()
        const id = `reasoning-${messageId ?? 'turn'}`
        this.closeText()
        if (this.open.reasoning !== id) {
            this.closeReasoning()
            this.open.reasoning = id
            this.emit({ type: 'reasoning-start', id })
        }
        this.emit({ type: 'reasoning-delta', id, delta })
    }

    private toolCall(update: AcpToolCall): void {
        const known = this.calls.get(update.toolCallId)
        if (!known) {
            this.releaseHeld()
            this.closeAll()
            const { toolName, input } = this.dialect.toolCall(update)
            const json = JSON.stringify(input)
            this.calls.set(update.toolCallId, { toolName, done: false })
            this.emit({ type: 'tool-input-start', id: update.toolCallId, toolName, providerExecuted: true, dynamic: true })
            this.emit({ type: 'tool-input-delta', id: update.toolCallId, delta: json })
            this.emit({ type: 'tool-input-end', id: update.toolCallId })
            this.emit({ type: 'tool-call', toolCallId: update.toolCallId, toolName, input: json, providerExecuted: true, dynamic: true })
        }
        const call = this.calls.get(update.toolCallId)!
        if (call.done || (update.status !== 'completed' && update.status !== 'failed')) return
        call.done = true
        this.emit({ type: 'tool-result', toolCallId: update.toolCallId, toolName: call.toolName, result: (agyToolResult(update) ?? '') as ToolResultValue, dynamic: true, ...(update.status === 'failed' ? { isError: true } : {}) })
    }

    update(update: AcpUpdate): void {
        switch (update.sessionUpdate) {
            case 'agent_message_chunk':
            case 'agent_thought_chunk': {
                const chunk = update as Extract<AcpUpdate, { content: unknown; messageId?: string }>
                const delta = chunk.content?.type === 'text' && typeof chunk.content.text === 'string' ? chunk.content.text : ''
                if (!delta) return
                if (update.sessionUpdate === 'agent_thought_chunk') return this.thought(delta, chunk.messageId)
                return this.message(delta, chunk.messageId)
            }
            case 'tool_call':
            case 'tool_call_update':
                return this.toolCall(update as AcpToolCall)
            case 'usage_update': {
                const usage = update as Extract<AcpUpdate, { used: number; size: number }>
                if (typeof usage.used === 'number' && usage.used > 0) this.onOccupancy({ usedTokens: usage.used, maxTokens: Math.min(usage.size, this.maxTokens ?? usage.size) })
                return
            }
            default:
                return
        }
    }

    // A call the CLI never closed (the turn was stopped) still gets its result, or the history would
    // hold a call with no answer.
    closeCalls(reason: string): void {
        for (const [toolCallId, call] of this.calls) {
            if (call.done) continue
            call.done = true
            this.emit({ type: 'tool-result', toolCallId, toolName: call.toolName, result: reason, isError: true, dynamic: true })
        }
    }
}

type Generated = { content: Array<{ type: 'reasoning'; text: string } | { type: 'text'; text: string }>; finishReason: Extract<StreamPart, { type: 'finish' }>['finishReason']; usage: Extract<StreamPart, { type: 'finish' }>['usage']; providerMetadata: Extract<StreamPart, { type: 'finish' }>['providerMetadata']; warnings: [] }

// One-shot calls read the whole answer: the same session, gathered.
export async function gatheredAnswer(stream: ReadableStream<StreamPart>, callOptions: CallOptions, noAnswer: () => Error): Promise<Generated> {
    let text = ''
    let reasoning = ''
    let finish: Extract<StreamPart, { type: 'finish' }> | undefined
    const reader = stream.getReader()
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value.type === 'text-delta') text += value.delta
        if (value.type === 'reasoning-delta') reasoning += value.delta
        if (value.type === 'error') throw value.error
        if (value.type === 'finish') finish = value
    }
    if (!finish) throw noAnswer()
    const answer = callOptions.responseFormat?.type === 'json' ? withoutCodeFence(text) : text
    const content = [...(reasoning ? [{ type: 'reasoning' as const, text: reasoning }] : []), { type: 'text' as const, text: answer }]
    return { content, finishReason: finish.finishReason, usage: finish.usage, providerMetadata: finish.providerMetadata, warnings: [] }
}
