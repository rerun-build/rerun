import { describe, expect, it } from 'vitest'

import { firstOpenEntry, groupEntries, resolveEntry, type SettingsEntry } from './settings-entry'

const Glyph = () => null

const page = (id: SettingsEntry['id'], group: SettingsEntry['group'], extra?: Partial<SettingsEntry>): SettingsEntry => ({ id, scope: group === 'account' ? 'account' : 'workspace', group, icon: Glyph, label: id, description: '', ...extra })

const ENTRIES = [
    page('general', 'workspace', { disabledReason: 'Only an admin' }),
    page('storage', 'workspace'),
    page('members', 'team'),
    page('api_keys', 'developers', { action: () => {} }),
    page('alerts', 'activity'),
    page('profile', 'account'),
]

describe('the pages of Settings', () => {
    it('opens on the first page the person may open', () => {
        expect(firstOpenEntry(ENTRIES)?.id).toBe('storage')
        expect(firstOpenEntry([ENTRIES[0]])?.id).toBe('general')
    })

    it('finds a page by its id', () => {
        expect(resolveEntry(ENTRIES, 'members')?.id).toBe('members')
        expect(resolveEntry(ENTRIES, null)).toBeUndefined()
    })

    it('lists one side under its groups, in the order of the navigation', () => {
        expect(groupEntries(ENTRIES, 'workspace').map(section => [section.group, section.entries.map(entry => entry.id)])).toEqual([
            ['workspace', ['general', 'storage']],
            ['team', ['members']],
            ['developers', ['api_keys']],
            ['activity', ['alerts']],
        ])
        expect(groupEntries(ENTRIES, 'account')).toEqual([{ group: 'account', entries: [ENTRIES[5]] }])
    })
})
