import { describe, expect, it } from 'vitest'

import { vaultAccountNameIdeas, vaultAccountNameTaken } from './vault.js'

describe('naming an account of the Vault', () => {
    it('refuses the name of another account of the app, whatever its case', () => {
        expect(vaultAccountNameTaken(' work ', ['Work'])).toBe(true)
        expect(vaultAccountNameTaken('Personal', ['Work'])).toBe(false)
    })

    it('offers the reported name and the ideas, none typed already nor taken', () => {
        expect(vaultAccountNameIdeas(['@rerun.build', 'Work', 'Personal'], 'Instagram 2', ['work'])).toEqual(['@rerun.build', 'Personal'])
        expect(vaultAccountNameIdeas([null, undefined, 'Work', 'Work', 'Personal'], 'Personal', [])).toEqual(['Work'])
    })
})
