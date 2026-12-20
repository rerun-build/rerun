import { describe, expect, it } from 'vitest'

import { readSettingsLink, settingsLinkValue, withSettingsParam } from './settings-link'

describe('the address of a page of Settings', () => {
    it('reads a page, a side, or nothing it knows', () => {
        expect(readSettingsLink('roles')).toEqual({ page: 'roles' })
        expect(readSettingsLink('account')).toEqual({ scope: 'account' })
        expect(readSettingsLink('workspace')).toEqual({ scope: 'workspace' })
        expect(readSettingsLink('developers')).toBeNull()
        expect(readSettingsLink(null)).toBeNull()
    })

    it('names the page open, or the side of the list on a phone', () => {
        expect(settingsLinkValue('security', 'account')).toBe('security')
        expect(settingsLinkValue(null, 'account')).toBe('account')
    })

    it('sets and drops the param, keeping the rest of the address', () => {
        expect(withSettingsParam('https://app.example/?agent=a1#top', 'roles')).toBe('/?agent=a1&settings=roles#top')
        expect(withSettingsParam('https://app.example/?settings=roles&agent=a1', null)).toBe('/?agent=a1')
    })
})
