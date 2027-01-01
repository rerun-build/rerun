import { describe, expect, it } from 'vitest'
import { endsOnUnansweredCall, hasDuplicateToolParts, historyCovers, historyExtendsLastTurn, needsReconcile, showsNewQuestion } from '@/lib/chat/transcript-reconcile'

const user = { role: 'user', parts: [{ type: 'text' }] }
const assistant = { role: 'assistant', parts: [{ type: 'text' }] }

describe('historyCovers', () => {
    it('waits while the engine has not written the answer of the last turn yet', () => {
        expect(historyCovers([user, assistant], [user])).toBe(false)
    })

    it('waits while the last persisted row is still the user turn', () => {
        expect(historyCovers([user, assistant], [user, user])).toBe(false)
    })

    it('covers once the assistant row landed, even split over several rows', () => {
        expect(historyCovers([user, assistant], [user, assistant])).toBe(true)
        expect(historyCovers([user, assistant], [user, assistant, assistant])).toBe(true)
    })

    it('covers a live transcript that ends on the user turn as soon as that turn is persisted', () => {
        expect(historyCovers([user], [user])).toBe(true)
        expect(historyCovers([user], [])).toBe(false)
        expect(historyCovers([user, assistant, user], [user, assistant])).toBe(false)
    })

    it('is not fooled by the extra message a replay pushes on top of the persisted answer', () => {
        expect(historyCovers([user, assistant, assistant], [user, assistant])).toBe(true)
    })
})

describe('hasDuplicateToolParts', () => {
    const staticDone = { type: 'tool-db_query', toolCallId: 'c1', state: 'output-available' }
    const dynamicStuck = { type: 'dynamic-tool', toolCallId: 'c1', state: 'input-available' }

    it('flags a call held both as the persisted static part and as a replayed dynamic one', () => {
        expect(hasDuplicateToolParts({ role: 'assistant', parts: [staticDone, dynamicStuck] })).toBe(true)
    })

    it('ignores a message whose parts are all of one shape', () => {
        expect(hasDuplicateToolParts({ role: 'assistant', parts: [staticDone, { ...staticDone, toolCallId: 'c2' }] })).toBe(false)
        expect(hasDuplicateToolParts({ role: 'assistant', parts: [dynamicStuck, { ...dynamicStuck, toolCallId: 'c2' }] })).toBe(false)
    })

    it('ignores different calls that merely mix shapes', () => {
        expect(hasDuplicateToolParts({ role: 'assistant', parts: [staticDone, { ...dynamicStuck, toolCallId: 'c2' }] })).toBe(false)
    })
})

describe('needsReconcile', () => {
    const done = { type: 'dynamic-tool', toolCallId: 'c1', state: 'output-available' }

    it('asks for the transcript when nothing streamed after the user turn', () => {
        expect(needsReconcile([user])).toBe(true)
        expect(needsReconcile([])).toBe(true)
    })

    it('leaves a settled answer alone', () => {
        expect(needsReconcile([user, { role: 'assistant', parts: [{ type: 'text' }, done] }])).toBe(false)
    })

    it('asks for the transcript when a call is left without its output', () => {
        expect(needsReconcile([user, { role: 'assistant', parts: [{ ...done, state: 'input-available' }] }])).toBe(true)
        expect(needsReconcile([user, { role: 'assistant', parts: [{ ...done, state: 'input-streaming' }] }])).toBe(true)
    })

    it('does not wait on the quick replies, which never get an output', () => {
        expect(needsReconcile([user, { role: 'assistant', parts: [{ type: 'text' }, { type: 'tool-suggest_replies', toolCallId: 'q1', state: 'input-available' }] }])).toBe(false)
        expect(needsReconcile([user, { role: 'assistant', parts: [{ type: 'text' }, { type: 'dynamic-tool', toolName: 'mcp__rerun__suggest_replies', toolCallId: 'q1', state: 'input-available' }] }])).toBe(false)
    })

    it('does not mistake a pending approval for a missing output', () => {
        expect(needsReconcile([user, { role: 'assistant', parts: [{ ...done, state: 'approval-requested' }] }])).toBe(false)
    })

    it('asks for the transcript when a call is held twice', () => {
        const persisted = { type: 'tool-db_query', toolCallId: 'c1', state: 'output-available' }
        expect(needsReconcile([user, { role: 'assistant', parts: [persisted, done] }])).toBe(true)
    })
})

describe('endsOnUnansweredCall', () => {
    const open = { type: 'dynamic-tool', toolName: 'mcp__rerun__call_agent', toolCallId: 'c1', state: 'input-available' }

    it('flags a reply left on a call without its output', () => {
        expect(endsOnUnansweredCall([user, { role: 'assistant', parts: [{ type: 'text' }, open] }])).toBe(true)
        expect(endsOnUnansweredCall([user, { role: 'assistant', parts: [{ ...open, state: 'input-streaming' }] }])).toBe(true)
    })

    it('counts a card waiting for the human as the end of the turn', () => {
        expect(endsOnUnansweredCall([user, { role: 'assistant', parts: [{ type: 'tool-ask_user', toolCallId: 'q1', state: 'input-available' }] }])).toBe(false)
        expect(endsOnUnansweredCall([user, { role: 'assistant', parts: [{ ...open, toolName: 'mcp__rerun__ask_user' }] }])).toBe(false)
    })

    it('leaves out the quick replies, a whole reply and a conversation that ends on the user', () => {
        expect(endsOnUnansweredCall([user, { role: 'assistant', parts: [{ type: 'text' }, { type: 'tool-suggest_replies', toolCallId: 'q1', state: 'input-available' }] }])).toBe(false)
        expect(endsOnUnansweredCall([user, { role: 'assistant', parts: [{ ...open, state: 'output-available' }] }])).toBe(false)
        expect(endsOnUnansweredCall([user])).toBe(false)
        expect(endsOnUnansweredCall([])).toBe(false)
    })
})

describe('historyExtendsLastTurn', () => {
    const text = (value: string) => ({ type: 'text', text: value })
    const call = (toolCallId: string, state = 'output-available') => ({ type: 'dynamic-tool', toolName: 'Bash', toolCallId, state })
    const persistedCall = (toolCallId: string) => ({ type: 'tool-Bash', toolCallId, state: 'output-available' })
    const reply = (...parts: { type: string }[]) => ({ role: 'assistant', parts })
    const shown = [user, reply(text('On it.'), call('t1'), text('Queued.'))]

    it('sees a call the screen never got', () => {
        expect(historyExtendsLastTurn(shown, [user, reply(text('On it.'), persistedCall('t1'), text('Queued.'), persistedCall('t2'))])).toBe(true)
    })

    it('sees text the screen never got, split over several rows or not', () => {
        expect(historyExtendsLastTurn(shown, [user, reply(text('On it.'), persistedCall('t1'), text('Queued. Done, it is ready.'))])).toBe(true)
        expect(historyExtendsLastTurn(shown, [user, reply(text('On it.'), persistedCall('t1')), reply(text('Queued.')), reply(text('Ready.'))])).toBe(true)
    })

    it('leaves a reply the transcript holds the same way, whatever its ids', () => {
        expect(historyExtendsLastTurn(shown, [user, reply(text('On it.'), persistedCall('t1'), text('Queued.'))])).toBe(false)
    })

    it('leaves the counting of new turns and unanswered calls to the other checks', () => {
        expect(historyExtendsLastTurn(shown, [...shown, user, reply(text('More.'))])).toBe(false)
        expect(historyExtendsLastTurn([user], [user, reply(text('Hi.'))])).toBe(false)
        expect(historyExtendsLastTurn([user, reply(call('t1', 'input-available'))], [user, reply(persistedCall('t1'), text('Done.'))])).toBe(false)
    })

    it('leaves a card open on screen as it is', () => {
        const card = { type: 'tool-ask_user', toolCallId: 'q1', state: 'input-available' }
        expect(historyExtendsLastTurn([user, reply(card)], [user, reply(card, text('Asked.'))])).toBe(false)
    })
})

describe('showsNewQuestion', () => {
    it('sees a question asked from another device after the answer on screen', () => {
        expect(showsNewQuestion([user, assistant], [user, assistant, user])).toBe(true)
    })

    it('sees the question the screen already ends on, or opens with', () => {
        expect(showsNewQuestion([user], [user])).toBe(true)
        expect(showsNewQuestion([], [user])).toBe(true)
    })

    it('leaves a message older than the run, left unanswered by a turn that failed', () => {
        const leftUnanswered = { ...user, id: 'u2', metadata: { createdAt: '2026-12-31T08:50:00.000Z' } }
        expect(showsNewQuestion([user], [leftUnanswered], '2026-12-31T09:00:00.000Z')).toBe(false)
        expect(showsNewQuestion([user], [leftUnanswered], '2026-12-31T08:49:58.000Z')).toBe(true)
    })

    it('leaves a question whose answer is only on screen yet', () => {
        expect(showsNewQuestion([user, assistant], [user])).toBe(false)
    })

    it('sees none in a transcript that ends on an answer, or could not be read', () => {
        expect(showsNewQuestion([user, assistant], [user, assistant, user, assistant])).toBe(false)
        expect(showsNewQuestion([user, assistant], [])).toBe(false)
    })
})
