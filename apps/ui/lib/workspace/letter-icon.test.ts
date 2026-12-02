import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { WORKSPACE_LETTER_TINTS, workspaceIconSrc, workspaceLetterIcon } from './letter-icon'

const PUBLIC_DIR = join(__dirname, '../../public')
const GLYPHS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split(''), 'circle']

describe('workspaceLetterIcon', () => {
    it('draws the initial of the name, accents dropped', () => {
        expect(workspaceLetterIcon('acme')).toMatch(/^\/workspace-letters\/A-[a-z]+\.webp$/)
        expect(workspaceLetterIcon('Élan Studio')).toMatch(/^\/workspace-letters\/E-/)
        expect(workspaceLetterIcon('  42 Labs')).toMatch(/^\/workspace-letters\/4-/)
    })

    it('gives a chrome circle to a name outside A-Z and 0-9, or no name', () => {
        expect(workspaceLetterIcon('東京チーム')).toMatch(/^\/workspace-letters\/circle-/)
        expect(workspaceLetterIcon('Київ')).toMatch(/^\/workspace-letters\/circle-/)
        expect(workspaceLetterIcon('🚀 Launch')).toMatch(/^\/workspace-letters\/circle-/)
        expect(workspaceLetterIcon(null)).toMatch(/^\/workspace-letters\/circle-/)
    })

    it('keeps the same tint for the same name', () => {
        expect(workspaceLetterIcon('Northwind')).toBe(workspaceLetterIcon('Northwind'))
    })

    it('points at a file the app ships, for every glyph and tint', () => {
        for (const glyph of GLYPHS) {
            for (const tint of WORKSPACE_LETTER_TINTS) expect(existsSync(join(PUBLIC_DIR, 'workspace-letters', `${glyph}-${tint}.webp`)), `${glyph}-${tint}`).toBe(true)
        }
    })
})

describe('workspaceIconSrc', () => {
    it('keeps a logo of its own', () => {
        expect(workspaceIconSrc({ name: 'Acme', icon_url: 'https://cdn.example.com/acme.png' })).toBe('https://cdn.example.com/acme.png')
    })

    it('falls back on the letter', () => {
        expect(workspaceIconSrc({ name: 'Acme', icon_url: null })).toBe(workspaceLetterIcon('Acme'))
    })
})
