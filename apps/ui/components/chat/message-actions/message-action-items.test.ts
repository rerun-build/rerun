import { describe, expect, it } from 'vitest'

import { messageActionItems } from './message-action-items'

describe('messageActionItems', () => {
    it('offers every action of a coworker chat', () => {
        expect(messageActionItems({ isUser: true }).map(item => item.action)).toEqual(['edit', 'copy', 'link', 'delete'])
        expect(messageActionItems({ isUser: false }).map(item => item.action)).toEqual(['regenerate', 'copy', 'link', 'delete'])
    })

    it('keeps only what the chat runs, in the same order', () => {
        const offered = ['delete', 'copy'] as const
        expect(messageActionItems({ isUser: true, offered }).map(item => item.action)).toEqual(['copy', 'delete'])
        expect(messageActionItems({ isUser: false, offered }).map(item => item.action)).toEqual(['copy', 'delete'])
    })

    it('still says why Delete waits', () => {
        const [, remove] = messageActionItems({ isUser: false, changeBlockedReason: 'busy', offered: ['copy', 'delete'] })
        expect(remove).toMatchObject({ action: 'delete', disabledReason: 'busy' })
    })
})
