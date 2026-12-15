import type { ModelMessage } from 'ai'
import { visibleText } from '@rerun/contracts'
import { COMPACTION_CHARS_PER_TOKEN, COMPACTION_IDENTIFIER_CHARS, COMPACTION_USER_WORDS_TOKENS } from './config.js'

// What a summary paraphrases is lost for good: a commit, a path, an order number or an error only
// survives quoted exactly, and the person's own words only as they wrote them. Both are added by the
// engine to what the model wrote, out of the messages the summary replaces.

// Every repetition is bounded: a result of 40,000 dots or letters must cost a pass, not a square of it.
// An address keeps no query string: a signature or a token travels there.
const IDENTIFIER_PATTERNS = [
    /https?:\/\/[^\s"'<>()[\]{}`?#]{1,300}[^\s"'<>()[\]{}`.,;:!?#]/g,
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    /(?:\.{0,2}\/)?(?:[\w@.-]{1,64}\/){1,12}[\w@.-]{1,64}\.[A-Za-z0-9]{1,8}\b/g,
    /\b(?=[0-9a-f]{0,39}\d)(?=[0-9a-f]{0,39}[a-f])[0-9a-f]{7,40}\b/g,
    /\b[A-Z][A-Z0-9]{1,9}[-_#]\d{2,12}\b/g,
    /\b[A-Z]\w{0,60}(?:Error|Exception): [^\n"]{1,160}/g,
]

// An earlier summary, which the engine wrote for the model under one of its two preambles.
const isSummary = (text: string) => text.startsWith('The following is a compacted summary') || text.includes('Historical Task Snapshot')

// A pasted log weighs on the budget without telling what the person asked.
const USER_MESSAGE_CHARS = 2_000

// What reached the conversation in a user message without a person writing it: a webhook's payload, a
// text from outside the workspace. It is never quoted as the person's words.
const NOT_A_PERSON = /<(?:trigger_payload|untrusted)\b/

type Texts = { said: string[]; worked: string[] }

function textsOf(messages: ModelMessage[]): Texts {
    const said: string[] = []
    const worked: string[] = []
    for (const message of messages) {
        if (message.role === 'system') continue
        const text = visibleText(message.content, '\n')
        if (message.role === 'user' && text && !isSummary(text) && !NOT_A_PERSON.test(text)) said.push(text)
        else if (text) worked.push(text)
        if (Array.isArray(message.content))
            for (const part of message.content as Array<{ type: string; input?: unknown; output?: unknown }>) {
                if (part.type === 'tool-call') worked.push(JSON.stringify(part.input ?? {}))
                if (part.type === 'tool-result') worked.push(typeof part.output === 'object' && part.output && 'value' in part.output ? String((part.output as { value: unknown }).value) : JSON.stringify(part.output ?? ''))
            }
    }
    return { said, worked }
}

/** The identifiers of the messages, what the person wrote first, the latest first, each once, within `budget` characters. */
export function identifiersOf(messages: ModelMessage[], budget = COMPACTION_IDENTIFIER_CHARS): string[] {
    const { said, worked } = textsOf(messages)
    const found: string[] = []
    const seen = new Set<string>()
    let used = 0
    for (const text of [...said.reverse(), ...worked.reverse()])
        for (const pattern of IDENTIFIER_PATTERNS)
            for (const [match] of text.matchAll(pattern)) {
                const identifier = match.trim()
                if (seen.has(identifier) || [...seen].some(kept => kept.includes(identifier))) continue
                if (used + identifier.length + 3 > budget) return found
                seen.add(identifier)
                found.push(identifier)
                used += identifier.length + 3
            }
    return found
}

/** What the person wrote, word for word, the latest first, within `budgetTokens`. */
export function userWordsOf(messages: ModelMessage[], budgetTokens = COMPACTION_USER_WORDS_TOKENS): string[] {
    const words: string[] = []
    let left = budgetTokens * COMPACTION_CHARS_PER_TOKEN
    for (const text of textsOf(messages).said.reverse()) {
        const kept = text.length > USER_MESSAGE_CHARS ? `${text.slice(0, USER_MESSAGE_CHARS)} …[${text.length - USER_MESSAGE_CHARS} characters more]` : text
        if (kept.length > left) break
        words.push(kept)
        left -= kept.length
    }
    return words
}

// The appendix grows with the conversation's threshold: on a small window, 7,000 characters of identifiers
// and 6,000 tokens of words would leave no room for the tail kept after the summary.
const IDENTIFIER_SHARE = 0.02
const WORDS_SHARE = 0.04

// `earlier`: the summary the conversation opened on, whose identifiers carry over. `personal`: a person
// wrote the user messages; in a run nobody waits on they come from a routine, a webhook or a coworker.
export type AppendixOptions = { threshold: number; earlier?: ModelMessage; personal: boolean }

export function withSummaryAppendix(summary: string, replaced: ModelMessage[], { threshold, earlier, personal }: AppendixOptions): string {
    const identifiers = identifiersOf(earlier ? [earlier, ...replaced] : replaced, Math.min(COMPACTION_IDENTIFIER_CHARS, Math.floor(threshold * COMPACTION_CHARS_PER_TOKEN * IDENTIFIER_SHARE)))
    const words = personal ? userWordsOf(replaced, Math.min(COMPACTION_USER_WORDS_TOKENS, Math.floor(threshold * WORDS_SHARE))) : []
    const sections = [
        identifiers.length ? `### Identifiers, quoted exactly\n${identifiers.map(identifier => `- ${identifier}`).join('\n')}` : '',
        words.length ? `### The user's own words, latest first\n${words.map(text => `> ${text.replace(/\n/g, '\n> ')}`).join('\n\n')}` : '',
    ].filter(Boolean)
    return sections.length ? `${summary}\n\n${sections.join('\n\n')}` : summary
}
