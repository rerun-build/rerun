import type { AuthorTurn } from './chat-author.js'
import { DAY_MS } from './durations.js'

export const TIME_BREAK_GAP_MS = 60 * 60 * 1000

export function calendarDaysBetween(earlier: Date, later: Date): number {
    const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
    return Math.round((startOf(later) - startOf(earlier)) / DAY_MS)
}

function opensStretch(previous: string, time: string): boolean {
    const before = new Date(previous)
    const current = new Date(time)
    return current.getTime() - before.getTime() >= TIME_BREAK_GAP_MS || calendarDaysBetween(before, current) !== 0
}

/** The messages that open a stretch of the conversation: the first one, a new day, or a word after an hour of silence. */
export function timeBreaksOf(times: readonly string[]): Set<number> {
    const breaks = new Set<number>()
    times.forEach((time, index) => {
        if (index === 0 || opensStretch(times[index - 1], time)) breaks.add(index)
    })
    return breaks
}

/** A person who picks the thread back up hours later starts a new group, under its own separator. */
export function splitTurnsAtBreaks<M extends { id: string }>(turns: readonly AuthorTurn<M>[], breaks: ReadonlySet<number>): AuthorTurn<M>[] {
    return turns.flatMap(turn => {
        const pieces: AuthorTurn<M>[] = []
        for (const item of turn.items) {
            const current = pieces.at(-1)
            if (current && !breaks.has(item.index)) current.items.push(item)
            else pieces.push({ key: pieces.length === 0 ? turn.key : item.message.id, authorId: turn.authorId, relayed: turn.relayed, items: [item] })
        }
        return pieces
    })
}

export type TimedMessage = { id: string; metadata?: unknown }

export function messageCreatedAt(message: Partial<TimedMessage> | undefined): string | undefined {
    const createdAt = (message?.metadata as { createdAt?: unknown } | undefined)?.createdAt
    return typeof createdAt === 'string' ? createdAt : undefined
}

/**
 * When each message was written. The history carries the engine's time; a message sent or streamed
 * since the conversation was read has none until it is read back, so it is dated the moment it first
 * showed up, kept in `firstSeen` across renders.
 */
export function messageTimesOf(messages: readonly TimedMessage[], firstSeen: Map<string, string>, now: () => string = () => new Date().toISOString()): string[] {
    return messages.map(message => {
        const createdAt = messageCreatedAt(message)
        if (createdAt) return createdAt
        const seen = firstSeen.get(message.id) ?? now()
        firstSeen.set(message.id, seen)
        return seen
    })
}
