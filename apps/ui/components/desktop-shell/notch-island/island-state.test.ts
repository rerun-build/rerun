import { COWORKER_DOCK_FOREMAN_ID, type CoworkerDockNote } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import type { InboxPeek } from '@/hooks/useInboxPeek'

import { currentAlert, enqueueAlerts, islandAnswerText, islandCrew, islandRequestOf } from './island-state'

const note = (id: string, status: string, updatedAt: string, extra: Partial<CoworkerDockNote> = {}): CoworkerDockNote => ({ id, agentId: 'lea', status, title: `Title ${id}`, text: `Text ${id}`, updatedAt, sessionId: 's1', engineSessionId: null, ...extra })

const ready = (pending: { kind: string; input: Record<string, unknown> } | null, ask = ''): InboxPeek => ({
    state: 'ready',
    sessionId: 's1',
    peek: { pending: pending && { kind: pending.kind as never, toolCallId: 'call-1', input: pending.input }, ask, before: null, proposal: null },
})

describe('islandCrew', () => {
    it('keeps whoever waits, stopped or works, in the order of the Live Activity, with what it is doing', () => {
        const crew = islandCrew([
            { id: 'sam', name: 'Sam', mood: 'working', pending: 0, activity: { line: 'Writing the report', since: '2026-12-11T10:00:00Z' } },
            { id: 'idle', name: 'Idle', mood: 'idle', pending: 0 },
            { id: 'nora', name: 'Nora', mood: 'working', pending: 0, activity: { line: 'Reading tickets', since: '2026-12-11T09:00:00Z' } },
            { id: COWORKER_DOCK_FOREMAN_ID, name: 'Chief of Staff', mood: 'error', pending: 0 },
            { id: 'lea', name: 'Léa', mood: 'waiting', pending: 1, activity: { line: 'Q4 invoices', since: null } },
            { id: 'asleep', name: 'Asleep', mood: 'asleep', pending: 0 },
        ])
        expect(crew.map(member => member.id)).toEqual(['lea', COWORKER_DOCK_FOREMAN_ID, 'nora', 'sam'])
        expect(crew[0]).toEqual({ id: 'lea', name: 'Léa', state: 'waiting', line: 'Q4 invoices', since: null })
        expect(crew[1].line).toBe('')
    })
})

describe('enqueueAlerts and currentAlert', () => {
    const first = note('first', 'awaiting_approval', '2026-12-11T09:00:00Z')
    const second = note('second', 'awaiting_question', '2026-12-11T09:05:00Z')
    const done = note('done', 'done', '2026-12-11T09:02:00Z')

    it('never lets a run that ended take the place of a request', () => {
        const queue = enqueueAlerts(enqueueAlerts([], [first]), [done])
        expect(queue.map(entry => entry.id)).toEqual(['first', 'done'])
        expect(currentAlert(queue, [first, done])?.id).toBe('first')
    })

    it('puts a request before the runs that ended, after the requests already waiting', () => {
        const queue = enqueueAlerts(enqueueAlerts([], [done, first]), [second])
        expect(queue.map(entry => entry.id)).toEqual(['first', 'second', 'done'])
    })

    it('comes back to the request still waiting once the one on screen is let go', () => {
        const queue = enqueueAlerts([], [first, second, done])
        expect(currentAlert(queue.filter(entry => entry.id !== 'first'), [first, second, done])?.id).toBe('second')
    })

    it('skips a request answered somewhere else, and shows its latest version', () => {
        const queue = enqueueAlerts([], [first, second])
        expect(currentAlert(queue, [second])?.id).toBe('second')
        const later = { ...first, updatedAt: '2026-12-11T09:10:00Z' }
        expect(currentAlert(queue, [later, second])).toBe(later)
    })

    it('updates a note already queued in place, and leaves out what does not open the island', () => {
        const queue = enqueueAlerts(enqueueAlerts([], [first, done]), [{ ...first, updatedAt: '2026-12-11T09:20:00Z' }, note('err', 'error', '2026-12-11T09:21:00Z')])
        expect(queue.map(entry => `${entry.id}@${entry.updatedAt}`)).toEqual(['first@2026-12-11T09:20:00Z', 'done@2026-12-11T09:02:00Z'])
    })
})

describe('islandRequestOf', () => {
    const approval = note('a', 'awaiting_approval', '2026-12-11T09:00:00Z')

    it('waits while the request is read', () => {
        expect(islandRequestOf(approval, 'Léa', { state: 'loading' }, false)).toMatchObject({ busy: true, text: 'Text a' })
    })

    it('shows an approval with what the coworker wrote to ask', () => {
        const request = islandRequestOf(approval, 'Léa', ready({ kind: 'approval', input: { action: 'Send 12 invoices' } }, 'Send the Q4 invoices?'), false)
        expect(request).toEqual({ id: 'a', agentId: 'lea', name: 'Léa', status: 'awaiting_approval', text: 'Send the Q4 invoices?', busy: false })
    })

    it('answers a question of a few options on the spot', () => {
        const question = note('q', 'awaiting_question', '2026-12-11T09:00:00Z')
        const request = islandRequestOf(question, 'Sam', ready({ kind: 'question', input: { question: 'Which format?', options: ['PDF', { label: 'Notion' }] } }), true)
        expect(request).toMatchObject({ status: 'awaiting_question', text: 'Which format?', options: ['PDF', 'Notion'], busy: true })
    })

    it('answers on the spot a choice between three variants and none of them', () => {
        const question = note('q', 'awaiting_question', '2026-12-11T09:00:00Z')
        const variants = { questions: [{ header: 'SYN-1924', question: 'Which variant do you keep?', options: ['A', 'B', 'C', 'None'] }] }
        expect(islandRequestOf(question, 'Sam', ready({ kind: 'question', input: variants }), false)).toMatchObject({ options: ['A', 'B', 'C', 'None'] })
    })

    it('sends to the app what the island cannot answer', () => {
        const question = note('q', 'awaiting_question', '2026-12-11T09:00:00Z')
        const several = { questions: [{ question: 'One?', options: ['a'] }, { question: 'Two?', options: ['b'] }] }
        expect(islandRequestOf(question, 'Sam', ready({ kind: 'question', input: several }), false).open).toBe(true)
        expect(islandRequestOf(question, 'Sam', ready({ kind: 'question', input: { question: 'Pick', options: ['1', '2', '3', '4', '5'] } }), false).open).toBe(true)
        expect(islandRequestOf(question, 'Sam', ready({ kind: 'question', input: { question: 'Pick', options: ['1', '2'], multiple: true } }), false).open).toBe(true)
        expect(islandRequestOf(question, 'Sam', ready({ kind: 'secret', input: {} }), false).open).toBe(true)
        expect(islandRequestOf(question, 'Sam', { state: 'unreadable' }, false).open).toBe(true)
    })
})

describe('islandAnswerText', () => {
    it('allows or declines every action of an approval, as the chat writes it', () => {
        const peek = ready({ kind: 'approval', input: { approvals: [{ action: 'Send invoices' }, { action: 'Archive the drafts' }] } })
        expect(islandAnswerText(peek, 'allow')).toContain('1. **APPROVED** — Send invoices\n\n2. **APPROVED** — Archive the drafts')
        expect(islandAnswerText(peek, 'deny')).toContain('1. **DECLINED** — Send invoices')
    })

    it('answers a question with one of its options only', () => {
        const peek = ready({ kind: 'question', input: { question: 'Which format?', options: ['PDF', 'Notion'] } })
        expect(islandAnswerText(peek, 'Notion')).toBe('Here are my answers:\n\n**Which format?**\nNotion')
        expect(islandAnswerText(peek, 'Word')).toBeNull()
        expect(islandAnswerText({ state: 'loading' }, 'allow')).toBeNull()
    })
})
