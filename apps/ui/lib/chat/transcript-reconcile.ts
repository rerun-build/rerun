import { hitlKindOf, isToolPart, QUICK_REPLIES_TOOL, toolNameOf, writtenBefore, type TimedMessage } from '@rerun/contracts'

type PartLike = { type: string; text?: string; toolCallId?: string; toolName?: string; state?: string }
type MessageLike = { role: string; parts: readonly PartLike[] }

// The engine hands the replies over as a call with an input and no output: there is nothing
// left to wait for on it.
const isQuickRepliesPart = (part: PartLike) => toolNameOf(part) === QUICK_REPLIES_TOOL

const isOpenCall = (part: PartLike) => isToolPart(part) && !isQuickRepliesPart(part) && (part.state === 'input-streaming' || part.state === 'input-available')

export const userTurns = (messages: readonly MessageLike[]) => messages.filter(message => message.role === 'user').length

/**
 * Whether the persisted transcript holds everything the live one shows: every user turn (the engine
 * writes that row when the run starts), and the answer of the last turn once the live side has one.
 * The assistant row lands after the stream closed, so right after a run ends the history can still
 * lack it. Counting assistant messages would mislead: a replay pushes its own on top of the one the
 * history already gave the chat.
 */
export function historyCovers(live: readonly MessageLike[], history: readonly MessageLike[]): boolean {
    if (userTurns(history) < userTurns(live)) return false
    const lastLive = live[live.length - 1]
    if (!lastLive || lastLive.role !== 'assistant') return true
    return history[history.length - 1]?.role === 'assistant'
}

/**
 * Whether the persisted transcript ends on a question the live one lacks, or already shows unanswered.
 * A question stored before its answer is, on its own, no new one: the live side may hold that answer.
 * Nor is one older than the run that is followed (`startedAt`), left unanswered by a turn that failed.
 */
export function showsNewQuestion(live: readonly MessageLike[], history: readonly (MessageLike & Pick<TimedMessage, 'metadata'>)[], startedAt?: string): boolean {
    const asked = history.at(-1)
    if (asked?.role !== 'user' || writtenBefore(asked, startedAt)) return false
    return live.at(-1)?.role !== 'assistant' || userTurns(history) > userTurns(live)
}

/**
 * A run replayed onto the message that already holds its persisted answer: the AI SDK looks up a
 * streamed `dynamic-tool` part by type and never matches the static `tool-<name>` part the history
 * gave it, so every call lands twice and the streamed copy never gets its output.
 */
export function hasDuplicateToolParts(message: MessageLike): boolean {
    const staticIds = new Set<string>()
    const dynamicIds = new Set<string>()
    for (const part of message.parts) {
        if (!isToolPart(part) || !part.toolCallId) continue
        if (part.type === 'dynamic-tool') dynamicIds.add(part.toolCallId)
        else staticIds.add(part.toolCallId)
    }
    for (const id of dynamicIds) if (staticIds.has(id)) return true
    return false
}

/**
 * Whether the live transcript still needs the persisted one once the run is over: no answer at all
 * (nothing streamed), a call left without its output, or a call held twice. `approval-requested`
 * is a real waiting state, not a missing output.
 */
export function needsReconcile(live: readonly MessageLike[]): boolean {
    const last = live[live.length - 1]
    if (!last || last.role !== 'assistant') return true
    if (hasDuplicateToolParts(last)) return true
    return last.parts.some(isOpenCall)
}

/**
 * Whether the conversation ends on a call still waiting for its output. A card is left out: the
 * engine stores a turn only once its run is over, so a card the transcript holds open is a question
 * waiting for the human, which ends the turn.
 */
export function endsOnUnansweredCall(messages: readonly MessageLike[]): boolean {
    const last = messages[messages.length - 1]
    return last?.role === 'assistant' && last.parts.some(part => isOpenCall(part) && !hitlKindOf(toolNameOf(part)))
}

const lastTurnParts = (messages: readonly MessageLike[]) => {
    const start = messages.findLastIndex(message => message.role === 'user') + 1
    return messages.slice(start).flatMap(message => message.parts)
}

const textLength = (parts: readonly PartLike[]) => parts.reduce((length, part) => length + (part.type === 'text' ? (part.text?.length ?? 0) : 0), 0)

/**
 * Whether the persisted transcript carries the last reply further than the screen: a stream cut
 * between two steps leaves every call answered, so nothing on screen looks unfinished, yet the run
 * went on with more calls and more text (RER-1719). Compared on content, not ids: a reply streamed
 * whole keeps the ids the SDK gave it, and replacing it with the same reply would remount it. A
 * card still open on screen is left alone, with whatever is being typed in it.
 */
export function historyExtendsLastTurn(live: readonly MessageLike[], history: readonly MessageLike[]): boolean {
    if (live.at(-1)?.role !== 'assistant' || history.at(-1)?.role !== 'assistant') return false
    if (userTurns(history) !== userTurns(live)) return false
    const shown = lastTurnParts(live)
    if (shown.some(isOpenCall)) return false
    const persisted = lastTurnParts(history)
    const shownCalls = new Set(shown.filter(isToolPart).map(part => part.toolCallId))
    if (persisted.some(part => isToolPart(part) && !shownCalls.has(part.toolCallId))) return true
    return textLength(persisted) > textLength(shown)
}
