import { describe, expect, it } from 'vitest'

import { memberHandlesOf } from './member-mentions.js'
import { remoteHandleFromName } from './remote-computer.js'
import { foldText, slugify } from './slug.js'

describe('foldText', () => {
    it('drops case and accents, and keeps what has no plain spelling', () => {
        expect(['Dévis', 'Œuvre', 'Straße', 'Ñandú', 'Crème brûlée'].map(foldText)).toEqual(['devis', 'œuvre', 'straße', 'nandu', 'creme brulee'])
    })

    it('spells compatibility characters plainly', () => {
        expect(['ﬁn', 'x²', 'ＡＢＣ'].map(foldText)).toEqual(['fin', 'x2', 'abc'])
    })

    it('drops the vowel signs of Arabic and Hebrew', () => {
        expect(foldText('مَرْحَبًا')).toBe('مرحبا')
        expect(foldText('שָׁלוֹם')).toBe('שלום')
    })

    it('keeps the vowel signs and the virama of an Indic script', () => {
        expect(foldText('नमस्ते')).toBe('नमस्ते')
    })
})

describe('slugify', () => {
    it('gives the handles the member mentions and the linked computers always had', () => {
        expect(slugify('  Élodie Martin-Dupré ', { maxLength: 32 })).toBe('elodie-martin-dupre')
        expect(remoteHandleFromName('MacBook Pro de Zoë')).toBe('macbook-pro-de-zoe')
        expect(memberHandlesOf([{ id: 'u1', name: 'Ñandú Pérez' }], []).get('u1')).toBe('nandu')
    })
})
