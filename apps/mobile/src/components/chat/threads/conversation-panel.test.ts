import type { Conversation } from '@rerun/contracts'

import { byDate, panelThreads } from '@/components/chat/threads/conversation-panel'
import type { ThreadItem } from '@/components/chat/threads/general-threads'

// In the time zone of the machine: the sections end at its midnight.
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString()

const thread = (title: string, createdAt: string, updatedAt: string): ThreadItem => ({ id: title, title, status: 'idle', source: 'dashboard', automationName: null, outcome: null, originAgentName: null, createdAt, updatedAt })

const conversation = (item: ThreadItem): Conversation => ({ id: item.id, agentId: 'a', engineSessionId: `engine-${item.id}`, title: item.title, status: item.status, source: item.source, updatedAt: item.updatedAt, originAgentName: null, kind: 'thread', createdAt: item.createdAt })

const sectionsOf = (threads: readonly ThreadItem[], now: Date) => byDate(threads, now).map(({ section, threads: inSection }) => [section, inSection.map(item => item.title)])

const now = new Date(2026, 11, 28, 15, 39)

describe('byDate', () => {
    it('puts a conversation used again at the top, under the day it was last used', () => {
        const threads = [
            thread('Audi A3', local(24, 11, 43), local(24, 11, 53)),
            thread('Call', local(17, 12, 5), local(17, 12, 12)),
            thread('Bumper repair', local(16, 20, 12), local(16, 20, 33)),
            thread('Phase 1 and phase 2', local(14, 23, 55), local(28, 15, 38)),
        ]
        expect(sectionsOf(threads, now)).toEqual([
            ['today', ['Phase 1 and phase 2']],
            ['week', ['Audi A3']],
            ['older', ['Call', 'Bumper repair']],
        ])
    })

    it('puts one used just before the current one right behind it', () => {
        const threads = [thread('Story page', local(28, 11, 44), local(28, 15, 30)), thread('Decision', local(27, 10), local(27, 10, 5)), thread('From ecom brain', local(24, 14, 53), local(28, 14, 27))]
        expect(sectionsOf(threads, now)).toEqual([
            ['today', ['Story page', 'From ecom brain']],
            ['yesterday', ['Decision']],
        ])
    })
})

describe('panelThreads', () => {
    const resumed = thread('Opened long ago', new Date(2026, 9, 1, 8).toISOString(), local(28, 15))
    const recent = Array.from({ length: 30 }, (_, i) => thread(`Recent ${i}`, local(20 + (i % 8), 8, i), local(20 + (i % 8), 9, i)))

    it('keeps an old conversation used again that the pages read so far stop before', () => {
        const threads = panelThreads([resumed, ...recent.slice(0, 29)].map(conversation), recent)
        expect(threads.map(item => item.id)).toContain(resumed.id)
        expect(byDate(threads, now)[0]?.threads[0]?.id).toBe(resumed.id)
        expect(new Set(threads.map(item => item.id)).size).toBe(threads.length)
    })

    it('lists them by the last time they were used, as their rows tell it', () => {
        const threads = panelThreads([resumed, ...recent.slice(0, 29)].map(conversation), recent)
        const lastUses = threads.map(item => item.updatedAt)
        expect(threads[0]?.id).toBe(resumed.id)
        expect(lastUses).toEqual([...lastUses].sort().reverse())
    })
})
