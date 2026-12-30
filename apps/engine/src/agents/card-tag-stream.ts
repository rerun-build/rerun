import { randomUUID } from 'node:crypto'
import type { LanguageModelMiddleware } from 'ai'
import { HITL_TOOL_NAMES, stripBridgePrefix } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { CLI_PROVIDERS } from './types.js'

// A model that closes its message with a <quick_replies> block learns that a tag in its text turns
// into an element of the chat, and writes a card the same way: `<ask_user>` as text, no tool call.
// The prompt forbids it and Opus writes it anyway, so the tag is cut out of the text on its way.
export const CARD_TAG_NAMES = Object.keys(HITL_TOOL_NAMES)

// The Claude CLI reads the history as one text where each earlier call is a `[Tool call: x({...})]`
// line at the end of its own turn, so on a long session the model writes the next call that way
// too (RER-404): the line runs nothing and shows its JSON. It always opens a line.
const TOOL_CALL_MARKER = '[Tool call: '
const TOOL_CALL_NAME = /^\s*\[Tool call: ([^(\s\]]+)/
// A call closed on its opening line, with or without an input: the greedy input runs to the last
// `)]`, so one inside a JSON string stays in it, and the model's own words after it are kept.
const CLOSED_TOOL_CALL = /^\s*\[Tool call: [^(\s\]]+(?:\(.*\))?\]/
// The last line of an input written over several lines, which opens on its closing brackets.
const CALL_CLOSING_LINE = /^\s*[}\]]*\)\]/
const CALL_CLOSE = ')]'
const afterCall = (rest: string): string | null => (/^[\s.,;:!?]*$/.test(rest) ? null : rest.trimStart())

export type TextCut = { kind: 'tag' | 'call'; name: string }
type CardCall = { toolName: string; input: Record<string, unknown> }

// Inside a card written as text, Haiku writes each argument as a tag of its own, `<questions>[…]</questions>`,
// or in Anthropic's invoke format, `<parameter name="questions">[…]</parameter>` then `</invoke>` (RER-1872).
// Left in the text, the chat hides the tags and shows the JSON. Only the head of a card holds them: once
// prose shows up, a tag is the model's markup (`<strong>`, `<br>`), and `<quick_replies>` is never one.
const HEAD_TAG = /<(\/)?invoke\b[^<>]*>|<parameter\s+name="([a-z][\w-]*)"\s*>|<([a-z][\w-]*)\s*>/i
const NOT_AN_ARGUMENT = new Set(['quick_replies'])
// `raw` is the argument as it was written, given back to the text when it never closes.
type OpenArgument = { key: string; close: string; value: string; raw: string }
type OpenCard = { name: string; args: Record<string, unknown>; inHead: boolean; argument: OpenArgument | null }

const argumentValue = (raw: string): unknown => {
    const value = raw.trim()
    try {
        return JSON.parse(value)
    } catch {
        return value
    }
}

const BRIDGE_PREFIXES = ['', 'rerun__', 'mcp__rerun__']
const TAG_BODIES = BRIDGE_PREFIXES.flatMap(prefix => CARD_TAG_NAMES.map(name => `${prefix}${name}`))
const CARD_TAG = new RegExp(`<\\/?(?:mcp__rerun__|rerun__)?(${CARD_TAG_NAMES.join('|')})(?:\\s[^>]*)?\\/?>`, 'g')

const FENCE = /^\s*```/


// A `<` that opens a card tag, or could still once more text arrives: the tag name is incomplete,
// or complete and waiting for its `>`. Held back until its line ends, where the tags are cut.
function opensCardTag(text: string): boolean {
    const body = text.slice(1).replace(/^\//, '')
    return TAG_BODIES.some(candidate => candidate.startsWith(body) || (body.startsWith(candidate) && /^(?:\s[^>]*)?\/?(?:>|$)/.test(body.slice(candidate.length))))
}

// A tag right behind a backtick is inline code: a coworker explaining the format keeps its text.
const quoted = (line: string, offset: number): boolean => offset > 0 && line[offset - 1] === '`'

const couldOpenToolCall = (line: string): boolean => {
    const start = line.trimStart()
    return TOOL_CALL_MARKER.startsWith(start) || start.startsWith(TOOL_CALL_MARKER)
}

// `released` counts the characters of the current line already sent, which hold no tag. `gap` is
// trailing whitespace held back so a cut at the end leaves none behind. `inCall` is a tool call
// written as text whose input runs over several lines and has not closed yet. `card` is a card tag
// opened and not closed yet (by its closing tag or `</invoke>`), with the arguments read at its head.
type LineState = { line: string; released: number; inFence: boolean; gap: string; cut: boolean; inCall: boolean; card: OpenCard | null }

// Removes the cards written as text from one model call's text, delta by delta: the card tags, and
// the lines of a tool call written as `[Tool call: ...]`. Only the tail of a line from a `<` that
// could still become a tag is held back, or a whole line that could still open a call; the tags of
// a complete line go when it ends, and a line that held nothing but a tag goes whole. The text after
// a cut flows again. Inside a code fence everything stays. The arguments written at the head of a card
// go too, and a card that held any is kept as the call it meant (`takeCalls`).
export class CardTagSplitter {
    private readonly states = new Map<string, LineState>()
    private readonly made: CardCall[] = []

    constructor(private readonly onCut: (cut: TextCut) => void) {}

    takeCalls(): CardCall[] {
        return this.made.splice(0)
    }

    delta(id: string, delta: string): string[] {
        const state = this.states.get(id) ?? { line: '', released: 0, inFence: false, gap: '', cut: false, inCall: false, card: null }
        this.states.set(id, state)
        let out = ''
        const emit = (text: string) => {
            const combined = state.gap + text
            const kept = combined.trimEnd().length
            out += combined.slice(0, kept)
            state.gap = combined.slice(kept)
        }
        let rest = delta
        while (rest) {
            const newline = rest.indexOf('\n')
            const piece = newline < 0 ? rest : rest.slice(0, newline + 1)
            rest = newline < 0 ? '' : rest.slice(newline + 1)
            state.line += piece
            if (piece.endsWith('\n')) {
                if (!state.inCall && FENCE.test(state.line)) state.inFence = !state.inFence
                const kept = this.clean(state, state.line)
                if (kept !== null) emit(kept.slice(state.released))
                state.line = ''
                state.released = 0
                continue
            }
            const hold = state.inFence ? -1 : this.holdFrom(state, state.line, state.released)
            const upTo = hold < 0 ? state.line.length : hold
            if (upTo > state.released) {
                emit(state.line.slice(state.released, upTo))
                state.released = upTo
            }
        }
        return out ? [out] : []
    }

    end(id: string): string[] {
        const state = this.states.get(id)
        this.states.delete(id)
        if (!state) return []
        const kept = this.clean(state, state.line)
        const rest = (kept === null ? '' : kept.slice(state.released)) + this.closeCard(state)
        if (rest) return [state.gap + rest]
        return state.cut || !state.gap ? [] : [state.gap]
    }

    // The line without its tags or its tool call written as text; `null` when they were all it held,
    // so the line goes whole. A call that never closes ends on the first blank line, which no JSON
    // holds, so the rest of the message is never lost with it.
    private clean(state: LineState, line: string): string | null {
        if (state.inCall) {
            if (!line.trim()) {
                state.inCall = false
                return line
            }
            const closing = CALL_CLOSING_LINE.exec(line)
            if (closing) {
                state.inCall = false
                return afterCall(line.slice(closing[0].length))
            }
            if (line.trimEnd().endsWith(CALL_CLOSE)) state.inCall = false
            return null
        }
        if (state.inFence) return line
        const call = TOOL_CALL_NAME.exec(line)
        if (call) {
            state.cut = true
            this.onCut({ kind: 'call', name: stripBridgePrefix(call[1]!) })
            const closed = CLOSED_TOOL_CALL.exec(line)
            state.inCall = !closed
            return closed ? afterCall(line.slice(closed[0].length)) : null
        }
        let removed = false
        let cleaned = ''
        let from = 0
        const keepBody = (text: string) => {
            const body = this.cardBody(state, text)
            cleaned += body.text
            removed ||= body.removed
        }
        for (const match of line.matchAll(CARD_TAG)) {
            if (quoted(line, match.index)) continue
            keepBody(line.slice(from, match.index))
            from = match.index + match[0].length
            removed = true
            state.cut = true
            this.onCut({ kind: 'tag', name: match[1]! })
            cleaned += this.closeCard(state)
            if (!match[0].startsWith('</') && !match[0].endsWith('/>')) state.card = { name: match[1]!, args: {}, inHead: true, argument: null }
        }
        keepBody(line.slice(from))
        return removed && !cleaned.trim() ? null : cleaned
    }

    // The text of an open card without the arguments written at its head, which the card keeps. Its prose stays.
    private cardBody(state: LineState, text: string): { text: string; removed: boolean } {
        const card = state.card
        if (!card) return { text, removed: false }
        let rest = text
        let kept = ''
        let removed = false
        while (rest) {
            const argument = card.argument
            if (argument) {
                removed = true
                const close = rest.indexOf(argument.close)
                if (close < 0) {
                    argument.value += rest
                    argument.raw += rest
                    break
                }
                argument.value += rest.slice(0, close)
                card.args[argument.key] = argumentValue(argument.value)
                rest = rest.slice(close + argument.close.length)
                card.argument = null
                continue
            }
            const tag = card.inHead ? HEAD_TAG.exec(rest) : null
            const before = tag ? rest.slice(0, tag.index) : rest
            const key = tag?.[2] ?? tag?.[3]
            if (!tag || before.trim() || (key && NOT_AN_ARGUMENT.has(key))) {
                if (before.trim() || tag) card.inHead = false
                kept += rest
                break
            }
            kept += before
            removed = true
            rest = rest.slice(tag.index + tag[0].length)
            if (tag[1]) {
                this.closeCard(state)
                kept += rest
                break
            }
            if (key) card.argument = { key, close: tag[2] ? '</parameter>' : `</${key}>`, value: '', raw: tag[0] }
        }
        return { text: kept, removed }
    }

    // The argument still open goes back to the text: everything after its opening tag went into it.
    private closeCard(state: LineState): string {
        const card = state.card
        state.card = null
        if (!card) return ''
        if (Object.keys(card.args).length) this.made.push({ toolName: card.name, input: card.args })
        return card.argument?.raw ?? ''
    }

    private holdFrom(state: LineState, line: string, from: number): number {
        if (state.inCall || state.card?.inHead || state.card?.argument || (from === 0 && couldOpenToolCall(line))) return from
        for (let i = line.indexOf('<', from); i >= 0; i = line.indexOf('<', i + 1)) {
            if (!quoted(line, i) && opensCardTag(line.slice(i))) return i
        }
        return -1
    }
}

// The Stop hook's view of a message is the stream's: a tag or a call in a code fence, or a tag in
// inline code, stays in the text, so it is no reason to hold the turn.
export function firstTextCut(text: string): TextCut | null {
    let first: TextCut | null = null
    const splitter = new CardTagSplitter(cut => (first ??= cut))
    splitter.delta('message', text)
    splitter.end('message')
    return first
}

type FinishReason = { unified: string; raw?: string }
type StreamPart = { type: string; id?: string; delta?: string; text?: string; toolCallId?: string; toolName?: string; input?: string; finishReason?: FinishReason }

const madeIntoCall = (finishReason: FinishReason | undefined) => ({ unified: 'tool-calls' as const, raw: finishReason?.raw })
// A step cut short (`length`, `error`, a stream the server hung up on) may hold half an argument: no call.
const endedNaturally = (finishReason: FinishReason | undefined) => finishReason?.unified === 'stop' || finishReason?.unified === 'tool-calls'

// A CLI runs its tools in its own process, so a call made up here would run nothing: there the card is
// only cut, and Claude's Stop hook asks the model for the call (RER-404). Elsewhere the SDK runs it,
// unless the model also made that very call.
export function createCardTagGuard(agentId: string, provider: string): LanguageModelMiddleware {
    const splitter = () => new CardTagSplitter(cut => logger.warn({ agentId, provider, kind: cut.kind, tool: cut.name }, 'card or tool call cut from model text'))
    const makesCalls = !(CLI_PROVIDERS as ReadonlySet<string>).has(provider)
    const callsOf = (split: CardTagSplitter, madeByModel: ReadonlySet<string>) =>
        split
            .takeCalls()
            .filter(call => !madeByModel.has(call.toolName))
            .map(call => {
                logger.warn({ agentId, provider, tool: call.toolName }, 'card written as text made into a call')
                return { type: 'tool-call' as const, toolCallId: `text_card_${randomUUID().slice(0, 12)}`, toolName: call.toolName, input: JSON.stringify(call.input) }
            })

    return {
        specificationVersion: 'v3',
        async wrapStream({ doStream }) {
            const result = await doStream()
            const split = splitter()
            const realCalls = new Set<string>()
            return {
                ...result,
                stream: result.stream.pipeThrough(
                    new TransformStream<StreamPart, StreamPart>({
                        transform(part, controller) {
                            if (part.type === 'text-delta' && typeof part.id === 'string' && typeof part.delta === 'string') {
                                for (const delta of split.delta(part.id, part.delta)) controller.enqueue({ ...part, delta })
                                return
                            }
                            if (part.type === 'text-end' && typeof part.id === 'string') {
                                for (const delta of split.end(part.id)) controller.enqueue({ type: 'text-delta', id: part.id, delta })
                            }
                            if (part.type === 'tool-call' && typeof part.toolName === 'string') realCalls.add(stripBridgePrefix(part.toolName))
                            if (part.type === 'finish' && makesCalls && endedNaturally(part.finishReason)) {
                                const calls = callsOf(split, realCalls)
                                for (const call of calls) controller.enqueue(call)
                                if (calls.length) {
                                    controller.enqueue({ ...part, finishReason: madeIntoCall(part.finishReason) })
                                    return
                                }
                            }
                            controller.enqueue(part)
                        },
                    }) as TransformStream
                ),
            }
        },
        async wrapGenerate({ doGenerate }) {
            const result = await doGenerate()
            const split = splitter()
            const content = result.content.flatMap((part, index): (typeof result.content)[number][] => {
                if (part.type !== 'text') return [part]
                const id = String(index)
                const text = [...split.delta(id, part.text), ...split.end(id)].join('')
                if (text === part.text) return [part]
                return text ? [{ ...part, text }] : []
            })
            const realCalls = new Set(content.flatMap(part => (part.type === 'tool-call' ? [stripBridgePrefix(part.toolName)] : [])))
            const calls = makesCalls && endedNaturally(result.finishReason) ? callsOf(split, realCalls) : []
            if (!calls.length) return { ...result, content }
            return { ...result, content: [...content, ...calls], finishReason: madeIntoCall(result.finishReason) }
        },
    }
}
