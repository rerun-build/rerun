import { describe, expect, it } from 'vitest'

import { ADDON_EVENTS, ADDON_SLUGS, addonEventOf, coworkersUsing, storedAddonEvent } from './addons.js'

describe('add-on events', () => {
    it('reads back every event under the name it is stored with', () => {
        for (const addon of ADDON_SLUGS) for (const event of ADDON_EVENTS[addon]) expect(addonEventOf(addon, storedAddonEvent(addon, event))).toBe(event)
    })

    it('keeps the names Linkup gives its own', () => {
        expect(ADDON_EVENTS.linkedin.map(event => storedAddonEvent('linkedin', event))).toEqual(['message_received', 'invitation_received', 'accepted_invitation'])
        expect(storedAddonEvent('slack', 'thread')).toBe('thread')
    })

    it('knows no event of another add-on', () => {
        expect(addonEventOf('whatsapp', 'invitation_received')).toBeNull()
        expect(addonEventOf('x', 'message')).toBeNull()
    })
})

describe('the coworkers using an add-on', () => {
    it('counts one holding two accounts once', () => {
        expect(coworkersUsing({ coworkers: [{ id: 'nora', events: [] }, { id: 'nora', events: ['message'] }] })).toBe(1)
    })

    it('counts only those it wakes when every coworker has it', () => {
        expect(coworkersUsing({ everyCoworker: true, coworkers: [{ id: 'nora', events: ['mail'] }, { id: 'scout', events: [] }] })).toBe(1)
    })
})
