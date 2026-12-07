import { describe, expect, it } from 'vitest'
import { messageDayLabel, messageTime } from '@rerun/ui/time'
import { splitTurnsAtBreaks, timeBreaksOf } from '@/lib/chat/message-times'
import { messageCreatedAt, messageTimesOf } from '@rerun/contracts'
import { authorTurnsOf } from '@/lib/chat/message-author'

const local = (day: number, hour: number, minute = 0) => new Date(2026, 9, day, hour, minute).toISOString()

describe('timeBreaksOf', () => {
    it('opens the conversation with a separator', () => {
        expect([...timeBreaksOf([local(26, 9)])]).toEqual([0])
    })

    it('starts a new stretch after an hour of silence, not before', () => {
        expect([...timeBreaksOf([local(26, 9), local(26, 9, 59), local(26, 10, 59)])]).toEqual([0, 2])
    })

    it('starts a new stretch on a new day, however close', () => {
        expect([...timeBreaksOf([local(25, 23, 50), local(26, 0, 5)])]).toEqual([0, 1])
    })

    it('has nothing to say about an empty conversation', () => {
        expect(timeBreaksOf([]).size).toBe(0)
    })
})

describe('splitTurnsAtBreaks', () => {
    const typed = (id: string) => ({ id, role: 'user', parts: [{ type: 'text', text: id }], metadata: { authorId: 'm1' } })

    it('cuts one person’s group where they picked the thread back up', () => {
        const turns = splitTurnsAtBreaks(authorTurnsOf([typed('a'), typed('b'), typed('c')]), new Set([0, 2]))
        expect(turns.map(turn => turn.items.map(item => item.message.id))).toEqual([['a', 'b'], ['c']])
        expect(turns.map(turn => turn.key)).toEqual(['a', 'c'])
        expect(turns.every(turn => turn.authorId === 'm1')).toBe(true)
    })
})

describe('messageDayLabel', () => {
    const now = new Date(2026, 9, 26, 15, 0)

    it('names the last days, then the date', () => {
        expect(messageDayLabel(local(26, 8), 'en', now)).toBe('Today')
        expect(messageDayLabel(local(25, 23, 59), 'en', now)).toBe('Yesterday')
        expect(messageDayLabel(local(22, 10), 'en', now)).toBe('Thursday')
        expect(messageDayLabel(local(19, 10), 'en', now)).toBe('Mon, Oct 19')
        expect(messageDayLabel(new Date(2025, 5, 27, 10).toISOString(), 'en', now)).toBe('Fri, Jun 27, 2025')
    })
})

describe('messageTime', () => {
    it('gives the hour and minute', () => {
        expect(messageTime(local(26, 9, 5))).toMatch(/^0?9:05/)
    })
})

describe('messageTimesOf', () => {
    const fromHistory = { id: 'a', metadata: { createdAt: '2026-10-26T09:00:00.000Z' } }
    const justSent = { id: 'b' }

    it('reads the time the engine wrote, and nothing else', () => {
        expect(messageCreatedAt(fromHistory)).toBe('2026-10-26T09:00:00.000Z')
        expect(messageCreatedAt({ id: 'c', metadata: { createdAt: 42 } })).toBeUndefined()
        expect(messageCreatedAt(undefined)).toBeUndefined()
    })

    it('dates a message without a time the first time it shows up, and keeps that date', () => {
        const firstSeen = new Map<string, string>()
        expect(messageTimesOf([fromHistory, justSent], firstSeen, () => '2026-10-26T10:00:00.000Z')).toEqual(['2026-10-26T09:00:00.000Z', '2026-10-26T10:00:00.000Z'])
        expect(messageTimesOf([fromHistory, justSent], firstSeen, () => '2026-10-26T11:00:00.000Z')).toEqual(['2026-10-26T09:00:00.000Z', '2026-10-26T10:00:00.000Z'])
    })
})
