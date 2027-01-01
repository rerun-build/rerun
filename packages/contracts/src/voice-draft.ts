import { appendAttachmentsRef, buildAttachmentsRef } from './chat-attachments.js'
import { prependQuote, type MessageQuote } from './chat-quote.js'
import type { ConversationMessageMetadata } from './conversation.js'
import { messageText } from './message-text.js'
import { appendVoiceMarker, buildVoiceMarker } from './voice.js'

/**
 * What a recording kept on the device knows of the message it will become. `path` and `transcript` come
 * one by one from the network, and each is kept as soon as it is there.
 */
export type KeptVoice = {
    /** False for words spoken to the Chief of Staff from the board: only the transcript leaves. */
    keepsAudio: boolean
    path?: string
    transcript?: string
    /** Handed to the chat once already, so its message may be in the conversation. */
    mayHaveLeft?: boolean
    /** Words alone: how many times in a row they had just been said when the chat took them (`timesJustSaid`). Absent until it does. */
    saidBefore?: number
    durationMs: number
    peaks: readonly number[]
    attachments: readonly string[]
    quote: MessageQuote | null
}

const markerOf = ({ durationMs, peaks }: KeptVoice, path: string) => buildVoiceMarker({ src: path, durationMs, levels: peaks })

/** The message a kept recording leaves as, or null while something of it is still missing. */
export function voiceDraftText(draft: KeptVoice): string | null {
    if (!draft.transcript || (draft.keepsAudio && !draft.path)) return null
    const spoken = draft.keepsAudio && draft.path ? appendVoiceMarker(draft.transcript, markerOf(draft, draft.path)) : draft.transcript
    return prependQuote(draft.attachments.length > 0 ? appendAttachmentsRef(spoken, buildAttachmentsRef(draft.attachments)) : spoken, draft.quote)
}

/** A request on a connection that died without a word would hold the recording on its way out for good. */
export const VOICE_DRAFT_PATIENCE_MS = 2 * 60 * 1000

type VoiceDraftWork = {
    /** The recording as it is kept now, or undefined once it was thrown away. */
    read: () => KeptVoice | undefined
    keep: (change: Partial<KeptVoice>) => void | Promise<void>
    upload: () => Promise<string>
    transcribe: () => Promise<string>
}

/**
 * Gets a kept recording ready to leave: its audio next to the conversation's files, its words written
 * down. Each is kept as soon as it is there, so another try only asks for what is missing. Null when
 * nothing was heard in it, or when it was thrown away meanwhile.
 */
export async function prepareVoiceDraft({ read, keep, upload, transcribe }: VoiceDraftWork): Promise<string | null> {
    const draft = read()
    if (!draft) return null
    const bringAudio = async () => {
        if (draft.keepsAudio && !draft.path) await keep({ path: await upload() })
    }
    const bringWords = async () => {
        if (draft.transcript) return
        const transcript = await transcribe()
        if (transcript) await keep({ transcript })
    }
    // Both are waited for: what one brought is kept even when the other failed.
    const failure = (await Promise.allSettled([bringAudio(), bringWords()])).find(result => result.status === 'rejected')
    if (failure) throw failure.reason
    const ready = read()
    const text = ready ? voiceDraftText(ready) : null
    if (text !== null) await keep({ mayHaveLeft: true })
    return text
}

/**
 * This text is the message of that recording. Its audio is its own; without it only the words tell, and
 * only once the chat took them.
 */
export function isVoiceDraftText(draft: KeptVoice, text: string): boolean {
    if (draft.keepsAudio) return !!draft.path && text.includes(markerOf(draft, draft.path))
    return draft.saidBefore !== undefined && !!draft.transcript && text.trim() === draft.transcript.trim()
}

type ThreadMessage = { role: string; parts: readonly { type: string; text?: string }[]; metadata?: unknown }

// The mobile app reads a conversation with the voice marker already lifted out of the text, into the metadata.
const liftedAudioOf = (message: ThreadMessage) => (message.metadata as ConversationMessageMetadata | undefined)?.voice?.src

const saidBy = (messages: readonly ThreadMessage[]) => messages.filter(message => message.role === 'user')

/** How many times in a row the person just said these words. Neither the ids nor the clocks of a message survive being read again. */
export function timesJustSaid(messages: readonly ThreadMessage[], words: string): number {
    const said = saidBy(messages)
    return said.length - 1 - said.findLastIndex(message => messageText(message).trim() !== words.trim())
}

/**
 * The conversation already holds the message of that recording. Words alone are only looked for in what the
 * person said last, once more than before they left: the same words said twice in a row are two messages.
 */
export function isVoiceDraftInThread(draft: KeptVoice, messages: readonly ThreadMessage[]): boolean {
    if (!draft.keepsAudio) return draft.saidBefore !== undefined && !!draft.transcript && timesJustSaid(messages, draft.transcript) > draft.saidBefore
    return saidBy(messages).some(message => (!!draft.path && liftedAudioOf(message) === draft.path) || isVoiceDraftText(draft, messageText(message)))
}

/**
 * A thread may have been opened by that recording. `firstMessage` is the start of what it opened with, as the
 * hub keeps it: words alone, so only its messages (`isVoiceDraftInThread`) tell for sure.
 */
export function mayOpenOnVoiceDraft(draft: KeptVoice, firstMessage: string | null | undefined): boolean {
    return !!firstMessage && !!draft.transcript?.trim().startsWith(firstMessage)
}

export type VoiceDraftConversation = {
    messages: readonly ThreadMessage[]
    queued: readonly { text: string }[]
    status: 'submitted' | 'streaming' | 'ready' | 'error'
}

/**
 * Where a kept recording stands in its conversation: `waiting` to leave, `shown` as a message that is not
 * out for good yet, `failed` as a message that never reached the hub, `out` once it is queued or answered.
 */
export function voiceDraftStanding(draft: KeptVoice, { messages, queued, status }: VoiceDraftConversation): 'waiting' | 'shown' | 'failed' | 'out' {
    if (queued.some(({ text }) => isVoiceDraftText(draft, text))) return 'out'
    if (!isVoiceDraftInThread(draft, messages)) return 'waiting'
    if (status === 'error') return 'failed'
    return status === 'streaming' || (status === 'ready' && messages.at(-1)?.role === 'assistant') ? 'out' : 'shown'
}
