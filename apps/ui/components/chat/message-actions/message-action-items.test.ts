import { describe, expect, it } from 'vitest'

import { messageActionItems } from './message-action-items'

describe('messageActionItems', () => {
    it('offers every action of a coworker chat', () => {
        expect(messageActionItems({ isUser: true }).map(item => item.action)).toEqual(['edit', 'copy', 'link', 'fork', 'delete'])
        expect(messageActionItems({ isUser: false }).map(item => item.action)).toEqual(['regenerate', 'copy', 'link', 'fork', 'delete'])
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

    it('adds the link of the desktop app after Copy link, in the menu only', () => {
        const items = messageActionItems({ isUser: false, appLink: true })
        expect(items.map(item => item.action)).toEqual(['regenerate', 'copy', 'link', 'appLink', 'fork', 'delete'])
        expect(items.filter(item => item.menuOnly).map(item => item.action)).toEqual(['appLink'])
    })

    it('offers the link of the desktop app wherever Copy link is offered', () => {
        expect(messageActionItems({ isUser: false, appLink: true, offered: ['copy', 'link'] }).map(item => item.action)).toEqual(['copy', 'link', 'appLink'])
    })

    it('leaves the link of the desktop app out of a chat that offers no link', () => {
        expect(messageActionItems({ isUser: false, appLink: true, offered: ['copy', 'fork', 'delete'] }).map(item => item.action)).toEqual(['copy', 'fork', 'delete'])
    })
})
