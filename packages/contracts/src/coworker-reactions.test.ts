import { describe, expect, it } from 'vitest'

import { COWORKER_REACTION_ID, isReactionAlone, withCoworkerReactions } from './coworker-reactions.js'

const person = (id: string, reactions?: { emoji: string; memberIds: string[] }[]) => ({ id, role: 'user', parts: [{ type: 'text', text: 'Thanks' }], metadata: { createdAt: 'then', ...(reactions && { reactions }) } })
const coworker = (input: unknown, state = 'output-available', toolName = 'react_to_message') => ({ id: 'reply', role: 'assistant', parts: [{ type: 'dynamic-tool', toolName, toolCallId: 'c1', state, input }] })
const reactionsOf = (message: { metadata?: unknown }) => (message.metadata as { reactions?: unknown } | undefined)?.reactions

describe('withCoworkerReactions', () => {
    it('sets the emoji on the message the call answers, a name the CLI bridge prefixed included', () => {
        for (const toolName of ['react_to_message', 'mcp__rerun__react_to_message']) {
            const [, answered] = withCoworkerReactions([person('engine-a'), person('live'), coworker({ emoji: '👍' }, undefined, toolName)])
            expect(reactionsOf(answered)).toEqual([{ emoji: '👍', memberIds: [COWORKER_REACTION_ID] }])
        }
    })

    it('sets it on the earlier message the call names', () => {
        const [earlier, answered] = withCoworkerReactions([person('engine-a'), person('live'), coworker({ emoji: '🎉', messageId: 'a' })])
        expect(reactionsOf(earlier)).toEqual([{ emoji: '🎉', memberIds: [COWORKER_REACTION_ID] }])
        expect(reactionsOf(answered)).toBeUndefined()
    })

    it('joins the emoji a member already set', () => {
        const [answered] = withCoworkerReactions([person('live', [{ emoji: '👍', memberIds: ['ana'] }]), coworker({ emoji: '👍' })])
        expect(reactionsOf(answered)).toEqual([{ emoji: '👍', memberIds: ['ana', COWORKER_REACTION_ID] }])
    })

    it('leaves alone what the history already carries, a call still running, a failed one and anything but an emoji', () => {
        const held = person('engine-a', [{ emoji: '👍', memberIds: [COWORKER_REACTION_ID] }])
        expect(withCoworkerReactions([held, coworker({ emoji: '👍' })])[0]).toBe(held)
        const bare = person('live')
        for (const reply of [coworker({ emoji: '👍' }, 'input-available'), coworker({ emoji: '👍' }, 'output-error'), coworker({ emoji: 'ok' })]) expect(withCoworkerReactions([bare, reply])[0]).toBe(bare)
    })

    it('leaves the other messages alone once the one it was set on is deleted, its answer read back or still live', () => {
        const earlier = [person('engine-a'), { ...coworker({}), id: 'engine-b', parts: [{ type: 'text', text: 'Friday' }] }]
        for (const id of ['engine-c', 'live-reply']) {
            const messages = [...earlier, { ...coworker({ emoji: '👍' }), id }]
            expect(withCoworkerReactions(messages)).toEqual(messages)
        }
    })

    it('sets nothing when the message the call names is not loaded', () => {
        const messages = [person('live'), coworker({ emoji: '🎉', messageId: 'older' })]
        expect(withCoworkerReactions(messages)).toEqual(messages)
    })

    it('hands back the same message while only the answer grows', () => {
        const question = person('live')
        const [first] = withCoworkerReactions([question, coworker({ emoji: '👍' })])
        const [second] = withCoworkerReactions([question, coworker({ emoji: '👍' })])
        expect(second).toBe(first)
    })
})

describe('isReactionAlone', () => {
    const thought = { type: 'reasoning', text: 'They only say thanks.' }
    const call = (toolName: string, state = 'output-available') => ({ type: 'dynamic-tool', toolName, toolCallId: toolName, state, input: { emoji: '👍' } })

    it('is an emoji set without a word nor another tool, whatever was thought first', () => {
        for (const parts of [[call('react_to_message')], [{ type: 'step-start' }, thought, call('react_to_message'), { type: 'text', text: ' ' }]]) expect(isReactionAlone(parts)).toBe(true)
    })

    it('is not an answer that says or does something else, nor a reaction that failed', () => {
        for (const parts of [[thought], [thought, call('react_to_message'), { type: 'text', text: 'You are welcome' }], [thought, call('react_to_message'), call('web_search')], [thought, call('react_to_message', 'output-error')]]) {
            expect(isReactionAlone(parts)).toBe(false)
        }
    })
})
