import type { LoadedConnection } from '../connections/types.js'
import { behaviourOf, CHAT_FORMAT_PROVIDERS, modelSeesImages } from '../agents/opencode.js'
import type { Provider } from '@rerun/contracts'
import type { ModelMessage } from 'ai'
import { newId } from '../lib/ids.js'
import { withoutReasoning } from './replayed-reasoning.js'

// Dropped in one go rather than one per step: every eviction rewrites the prompt from that picture
// on, and a provider's prefix cache only survives when that happens rarely.
const MAX_KEPT = 6
const KEPT_AFTER_EVICTION = 3

// A screenshot carries no caption; an image opened from a file names its path.
export type StoredScreenshot = { image: Buffer; mediaType: string; caption?: string }

export type ScreenshotStore = {
    add: (screenshot: StoredScreenshot) => string
    get: (id: string) => StoredScreenshot | undefined
    /** The picture that last made older ones leave. */
    evictedBy: () => string | undefined
}

// A tool result is frozen into the conversation the moment it is produced, so a picture put there
// would be stored, replayed and counted as text forever. The result only names its screenshot, the
// pictures live here for the length of the run, and each model call gets the recent ones attached.
export function createScreenshotStore(): ScreenshotStore {
    const kept = new Map<string, StoredScreenshot>()
    let evictedBy: string | undefined
    return {
        add: screenshot => {
            const id = newId()
            kept.set(id, screenshot)
            if (kept.size > MAX_KEPT) {
                for (const stale of [...kept.keys()].slice(0, kept.size - KEPT_AFTER_EVICTION)) kept.delete(stale)
                evictedBy = id
            }
            return id
        },
        get: id => kept.get(id),
        evictedBy: () => evictedBy,
    }
}

// A chat-completions tool message is text only: a provider speaking that format gets the picture
// in a user message right after it.
export type ScreenshotDelivery = 'tool-result' | 'user-message'

type ToolResultPart = Extract<Exclude<Extract<ModelMessage, { role: 'tool' }>['content'][number], { type: 'tool-approval-response' }>, { type: 'tool-result' }>

function screenshotNamedIn(part: { type: string }): { id: string; result: unknown } | null {
    if (part.type !== 'tool-result') return null
    const { output } = part as ToolResultPart
    if (output.type !== 'json') return null
    const id = (output.value as { screenshotId?: unknown } | null)?.screenshotId
    return typeof id === 'string' ? { id, result: output.value } : null
}

function screenshotOf(part: { type: string }, store: ScreenshotStore): { id: string; screenshot: StoredScreenshot; result: unknown } | null {
    const named = screenshotNamedIn(part)
    const screenshot = named && store.get(named.id)
    return screenshot ? { ...named, screenshot } : null
}

export function withScreenshots(messages: ModelMessage[], store: ScreenshotStore, delivery: ScreenshotDelivery): ModelMessage[] {
    return messages.flatMap((message): ModelMessage[] => {
        if (message.role !== 'tool') return [message]
        const found = message.content.map(part => screenshotOf(part, store))
        if (found.every(entry => entry === null)) return [message]
        if (delivery === 'user-message') {
            const pictures = found.filter(entry => entry !== null)
            return [
                message,
                {
                    role: 'user',
                    content: pictures.flatMap(({ id, screenshot }) => [
                        { type: 'text' as const, text: screenshot.caption ?? `Screenshot ${id}, your screen as that action left it:` },
                        { type: 'image' as const, image: screenshot.image, mediaType: screenshot.mediaType },
                    ]),
                },
            ]
        }
        const content = message.content.map((part, index) => {
            const entry = found[index]
            if (!entry) return part
            return {
                ...(part as ToolResultPart),
                output: {
                    type: 'content' as const,
                    value: [
                        { type: 'text' as const, text: JSON.stringify(entry.result) },
                        { type: 'image-data' as const, data: entry.screenshot.image.toString('base64'), mediaType: entry.screenshot.mediaType },
                    ],
                },
            }
        })
        return [{ ...message, content }]
    })
}

// A picture that leaves changes a message Anthropic has already read, and Anthropic refuses a thought
// once what came before it changed. The thoughts produced behind that step never saw the picture: they
// stay.
function withoutThoughtsBoundToDroppedPictures(messages: ModelMessage[], store: ScreenshotStore): ModelMessage[] {
    const evictedBy = store.evictedBy()
    const evictionIndex = evictedBy ? messages.findIndex(message => message.role === 'tool' && message.content.some(part => screenshotNamedIn(part)?.id === evictedBy)) : -1
    return messages.map((message, i) => (i < evictionIndex ? withoutReasoning(message) : message))
}

// A model that cannot see never gets the picture: OpenCode would drop it without a word, and the
// model would answer about a screen it never saw.
export function stepWithScreenshots(messages: ModelMessage[], store: ScreenshotStore | undefined, provider: Provider, model = '', connection?: LoadedConnection | null): { messages?: ModelMessage[] } {
    if (!store || !modelSeesImages(provider, model, connection)) return {}
    const behaviour = behaviourOf(provider, model, connection)
    const replayed = behaviour === 'anthropic' ? withoutThoughtsBoundToDroppedPictures(messages, store) : messages
    return { messages: withScreenshots(replayed, store, CHAT_FORMAT_PROVIDERS.has(behaviour) ? 'user-message' : 'tool-result') }
}
