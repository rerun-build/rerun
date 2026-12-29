import { describe, expect, it } from 'vitest'

import { messageActionItems } from './message-action-items'

describe('messageActionItems', () => {
    it('offers every action of a coworker chat', () => {
        expect(messageActionItems({ isUser: true }).map(item => item.action)).toEqual(['edit', 'copy', 'link', 'fork', 'delete'])
        expect(messageActionItems({ isUser: false }).map(item => item.action)).toEqual(['regenerate', 'readAloud', 'copy', 'link', 'fork', 'delete'])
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
        expect(items.map(item => item.action)).toEqual(['regenerate', 'readAloud', 'copy', 'link', 'appLink', 'fork', 'delete'])
        expect(items.filter(item => item.menuOnly).map(item => item.action)).toEqual(['readAloud', 'appLink'])
    })

    it('offers the link of the desktop app wherever Copy link is offered', () => {
        expect(messageActionItems({ isUser: false, appLink: true, offered: ['copy', 'link'] }).map(item => item.action)).toEqual(['copy', 'link', 'appLink'])
    })

    it('leaves the link of the desktop app out of a chat that offers no link', () => {
        expect(messageActionItems({ isUser: false, appLink: true, offered: ['copy', 'fork', 'delete'] }).map(item => item.action)).toEqual(['copy', 'fork', 'delete'])
    })

    it('reads a reply out loud from the menu, and stops it while it is read', () => {
        expect(messageActionItems({ isUser: true }).some(item => item.action === 'readAloud')).toBe(false)
        const readAloud = messageActionItems({ isUser: false }).find(item => item.action === 'readAloud')
        expect(readAloud?.menuOnly).toBe(true)
        expect(readAloud?.label).toBeUndefined()
        expect(messageActionItems({ isUser: false, reading: true }).find(item => item.action === 'readAloud')?.label).toBe('stopReading')
    })

    it('reads nothing out loud while a call speaks in the page', () => {
        expect(messageActionItems({ isUser: false, callHeld: true }).some(item => item.action === 'readAloud')).toBe(false)
    })
})
