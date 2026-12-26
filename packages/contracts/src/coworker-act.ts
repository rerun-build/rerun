import { hitlKindOf } from './chat-hitl.js'
import { QUICK_REPLIES_TOOL } from './chat-quick-replies.js'
import { chatCardOf, connectCardOf, eventCardOf, meetingNeedsMachineOf, startedMeetingOf } from './chat-tool-cards.js'
import { argsOf, ranToolName } from './chat-tool-display.js'
import { isToolPart, stripBridgePrefix, toolNameOf } from './chat-tool-name.js'
import { PAID_DATA_TOOL } from './paid-data.js'

// What a coworker is seen doing with a tool in hand. A tool whose name says nothing is `using`.
export const TOOL_GESTURES = ['searching', 'reading', 'writing', 'running', 'clicking', 'sending', 'using'] as const
export type ToolGesture = (typeof TOOL_GESTURES)[number]

// `working`: busy, without knowing on what. It is all a list and the board read off a status.
export type CoworkerAct = 'rest' | 'thinking' | 'working' | ToolGesture | 'waiting' | 'error' | 'done' | 'asleep'

const GESTURES: ReadonlySet<string> = new Set(TOOL_GESTURES)
export const isToolGesture = (act: CoworkerAct): act is ToolGesture => GESTURES.has(act)

const VERBS: Record<ToolGesture, string> = {
    searching: 'search find lookup query recall serp explore discover scan grep glob filter',
    reading: 'read get fetch show look analyze analyse describe check inspect retrieve transcribe summarize recap count verify details catalog',
    writing: 'write edit create update upsert add save set rename insert append patch generate generation propose build draw translate fill replace duplicate',
    running: 'exec execute bash deploy eval',
    clicking: 'navigate click scroll browse takeover',
    sending: 'send reply publish share notify forward invite submit delegate broadcast tweet',
    using: 'delete remove cancel archive install uninstall disconnect stop',
}

// Words that are as often the thing as the action (a list, a post, a run): read only when no verb is left.
const NOUNS: Record<ToolGesture, string> = {
    searching: '',
    reading: 'list view status open download export docs',
    writing: 'draft comment log note image',
    running: 'run shell command script job',
    clicking: 'browser computer screen',
    sending: 'post call message email',
    using: '',
}

const byWord = (words: Record<ToolGesture, string>) => new Map(TOOL_GESTURES.flatMap(gesture => words[gesture].split(' ').filter(Boolean).map(word => [word, gesture] as const)))
const gestureOfVerb = byWord(VERBS)
const gestureOfNoun = byWord(NOUNS)

const SERVER_PREFIX = /^mcp__.+?__/

function wordsOf(toolName: string): string[] {
    return stripBridgePrefix(toolName)
        .replace(SERVER_PREFIX, '')
        .replace(/([a-z\d])([A-Z])/g, '$1_$2')
        .toLowerCase()
        .split(/[^a-z\d]+/)
}

// The tool an app step really ran, and the action asked of an app of the Mac.
function actionOf(toolName: string, input: unknown): string {
    const action = toolName === 'remote_mac_app' ? argsOf(input)?.action : undefined
    return typeof action === 'string' ? action : ranToolName(toolName, input)
}

export function toolGestureOf(toolName: string, input?: unknown): ToolGesture {
    if (toolName === PAID_DATA_TOOL) return 'searching'
    const words = wordsOf(actionOf(toolName, input))
    for (const known of [gestureOfVerb, gestureOfNoun]) {
        const word = words.find(candidate => known.has(candidate))
        if (word) return known.get(word)!
    }
    return 'using'
}

type TurnPart = { type: string; text?: string; state?: string; toolName?: string; input?: unknown; output?: unknown }

// The tools both apps draw as a card of their own, outside the steps.
const CARDS = [chatCardOf, eventCardOf, connectCardOf, startedMeetingOf, meetingNeedsMachineOf]

// A part drawn among the steps of a message: a thought, or a tool that is neither a question to answer
// nor drawn as a card of its own.
function isStepPart(part: TurnPart, drawnAsCard: (part: TurnPart) => boolean): boolean {
    if (part.type === 'reasoning') return !!part.text?.trim() || part.state === 'streaming'
    if (!isToolPart(part)) return false
    const name = toolNameOf(part)
    if (name === QUICK_REPLIES_TOOL || (hitlKindOf(name) && part.state !== 'output-error')) return false
    return !CARDS.some(cardOf => cardOf(part)) && !drawnAsCard(part)
}

/**
 * The message the coworker stands in: the last one of the turn with steps beside it. A thread read back
 * from the hub keeps each step of a turn as a message of its own, so its last message may hold only the
 * words and the card that wait for an answer. `drawnAsCard` names the tools this app alone draws as a card.
 */
export function coworkerMessageIndex(messages: readonly { role: string; parts: readonly TurnPart[] }[], drawnAsCard: (part: TurnPart) => boolean = () => false): number {
    const lastAssistant = messages.findLastIndex(message => message.role === 'assistant')
    const turnStart = messages.findLastIndex(message => message.role === 'user')
    for (let index = lastAssistant; index > turnStart; index--) {
        const message = messages[index]
        if (message.role === 'assistant' && message.parts.some(part => isStepPart(part, drawnAsCard))) return index
    }
    return lastAssistant
}
