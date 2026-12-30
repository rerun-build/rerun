import { describe, expect, it } from 'vitest'

import { readSettingsLink, settingsLinkValue, withSettingsParam } from './settings-link'

const read = (query: string) => readSettingsLink(new URLSearchParams(query))

describe('the address of a page of Settings', () => {
    it('reads a page, a side, or nothing it knows', () => {
        expect(read('settings=roles')).toEqual({ page: 'roles' })
        expect(read('settings=account')).toEqual({ scope: 'account' })
        expect(read('settings=workspace')).toEqual({ scope: 'workspace' })
        expect(read('settings=developers')).toBeNull()
        expect(read('')).toBeNull()
    })

    it('reads the add-on open on its page, and only one it knows', () => {
        expect(read('settings=addons&addon=slack')).toEqual({ page: 'addons', addon: 'slack' })
        expect(read('settings=addons&addon=fax')).toEqual({ page: 'addons' })
        expect(read('settings=roles&addon=slack')).toEqual({ page: 'roles' })
    })

    it('opens the old page of the email domain on the add-on it became', () => {
        expect(read('settings=email')).toEqual({ page: 'addons', addon: 'email' })
    })

    it('names the page open, or the side of the list on a phone', () => {
        expect(settingsLinkValue('security', 'account')).toBe('security')
        expect(settingsLinkValue(null, 'account')).toBe('account')
    })

    it('sets and drops the param, keeping the rest of the address', () => {
        expect(withSettingsParam('https://app.example/?agent=a1#top', 'roles')).toBe('/?agent=a1&settings=roles#top')
        expect(withSettingsParam('https://app.example/?settings=roles&agent=a1', null)).toBe('/?agent=a1')
    })

    it('names the add-on open, and drops it with the page', () => {
        const open = withSettingsParam('https://app.example/?agent=a1', 'addons', 'slack')
        expect(new URL(open, 'https://app.example').searchParams.get('addon')).toBe('slack')
        expect(withSettingsParam(`https://app.example${open}`, 'roles')).toBe('/?agent=a1&settings=roles')
        expect(withSettingsParam(`https://app.example${open}`, null)).toBe('/?agent=a1')
    })
})
