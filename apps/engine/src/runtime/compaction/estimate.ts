import type { ModelMessage } from 'ai'
import { COMPACTION_CHARS_PER_TOKEN } from './config.js'

function partText(part: unknown): string {
    if (typeof part === 'string') return part
    if (!part || typeof part !== 'object') return ''
    const p = part as Record<string, unknown>
    if (typeof p.text === 'string') return p.text
    if (p.type === 'tool-call') return JSON.stringify(p.input ?? p.args ?? {})
    if (p.type === 'tool-result') return JSON.stringify(p.output ?? p.result ?? {})
    if (typeof p.input !== 'undefined') return JSON.stringify(p.input)
    if (typeof p.output !== 'undefined') return JSON.stringify(p.output)
    return JSON.stringify(p)
}

export function messageChars(message: ModelMessage): number {
    const content = message.content as unknown
    if (typeof content === 'string') return content.length
    if (Array.isArray(content)) return content.reduce((sum, part) => sum + partText(part).length, 0)
    return 0
}

// What one token of a model's tokenizer is worth in the characters counted here, read off real
// coworker requests (a prompt with its tools, and a history full of fetched pages) sent to each
// model (bench/tokens, 06/12/2026): Claude 2.7 and 2.4, GPT 4.7 and 3.9, Gemini 4.9 and 3.5,
// DeepSeek, Qwen, Kimi, MiniMax and Grok between 3.3 and 3.9. A count too short lets a conversation
// grow past the threshold, and past the price step of the model, before its first summary.
// A Rerun tier counts like the model the hub resolves it to (`RERUN_UPSTREAM_MODELS` of @rerun/contracts).
const CHARS_PER_TOKEN_BY_FAMILY: Array<{ pattern: RegExp; charsPerToken: number }> = [
    { pattern: /claude|haiku|sonnet|opus|^rerun-max$/i, charsPerToken: 2.6 },
    { pattern: /gpt|codex|^o\d|^rerun-(fast|smart)$/i, charsPerToken: 4.5 },
    { pattern: /gemini/i, charsPerToken: 4 },
]
const OTHER_MODELS_CHARS_PER_TOKEN = 3.6

export function modelCharsPerToken(model: string | undefined): number {
    if (!model) return COMPACTION_CHARS_PER_TOKEN
    return CHARS_PER_TOKEN_BY_FAMILY.find(family => family.pattern.test(model))?.charsPerToken ?? OTHER_MODELS_CHARS_PER_TOKEN
}

// `extraChars` is what the request carries besides the transcript, the tool schemas above all: a
// step pays them like any message, so the threshold has to see them.
export function estimateTokens(messages: ModelMessage[], system?: string, extraChars = 0, charsPerToken = COMPACTION_CHARS_PER_TOKEN): number {
    const systemChars = system ? system.length : 0
    const messageChars_ = messages.reduce((sum, m) => sum + messageChars(m), 0)
    return Math.ceil((systemChars + messageChars_ + extraChars) / charsPerToken)
}
