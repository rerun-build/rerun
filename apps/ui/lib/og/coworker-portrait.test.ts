import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { hashedBuddyLook } from '@rerun/ui/iso-grid/buddy-look'
import { describe, expect, it } from 'vitest'

import { coworkerPortraitUrl, portraitOfSlug, whiteLabelPortraitUrl } from './coworker-portrait'

const slugOf = (url: string) => new URL(url).pathname.split('/').at(-1) ?? ''

describe('coworkerPortraitUrl', () => {
    it('names the look a coworker was given, and reads it back', () => {
        const look = { eyes: 'heart', mouth: 'cat', color: '#f0127f', material: 'knit' } as const
        expect(portraitOfSlug(slugOf(coworkerPortraitUrl('agent-1', look)))).toEqual({ kind: 'buddy', look })
    })

    it('carries a colour picked freely, in lower case', () => {
        const look = { eyes: 'pill', mouth: 'none', color: '#FF7A00', material: 'fluffy' } as const
        expect(portraitOfSlug(slugOf(coworkerPortraitUrl('agent-1', look)))).toEqual({ kind: 'buddy', look: { ...look, color: '#ff7a00' } })
    })

    it('draws a coworker nobody dressed with the look hashed from its id, in the classic block', () => {
        const id = 'b4d2f6d0-5a3c-4c0e-9a43-0d8a7f6f2c11'
        expect(portraitOfSlug(slugOf(coworkerPortraitUrl(id, null)))).toEqual({ kind: 'buddy', look: { ...hashedBuddyLook(id), material: 'classic' } })
    })

    it('carries neither the id nor anything else than a look', () => {
        expect(coworkerPortraitUrl('secret-agent-id', null)).not.toContain('secret')
    })

    it('gives the Chief of Staff its orb', () => {
        expect(portraitOfSlug(slugOf(coworkerPortraitUrl(FOREMAN_AGENT_ID, null)))).toEqual({ kind: 'foreman' })
    })
})

describe('portraitOfSlug', () => {
    it.each(['', 'pill', 'pill-smile-0f52ff', 'pill-smile-0f52ff-marble', 'pill-smile-orange-classic', 'pill-smile-FF7A00-classic', 'pill-smile-ff7a0-classic', 'pill-smile-0f52ff-classic-extra', '../board'])('refuses %j', slug => {
        expect(portraitOfSlug(slug)).toBeNull()
    })
})

describe('whiteLabelPortraitUrl', () => {
    const ORIGIN = 'https://agents.nordlys.no'

    it('is the picture a coworker wears, a base image made absolute on the brand’s app', () => {
        expect(whiteLabelPortraitUrl({ imageUrl: '/coworker-images/analog/sky.webp', name: 'Kai', color: null }, ORIGIN)).toBe(`${ORIGIN}/coworker-images/analog/sky.webp`)
        expect(whiteLabelPortraitUrl({ imageUrl: 'https://cdn.test/a.webp', name: 'Kai', color: null }, ORIGIN)).toBe('https://cdn.test/a.webp')
    })

    it('draws the initials of one without a picture on the organization’s colour, and nothing else of it', () => {
        const url = whiteLabelPortraitUrl({ imageUrl: null, name: 'Kai Moreau', color: '#0E9F8E' }, ORIGIN)
        expect(url.startsWith(`${ORIGIN}/og/coworker/initials-KM-0e9f8e?`)).toBe(true)
        expect(url).not.toContain('Moreau')
        expect(portraitOfSlug(slugOf(url))).toEqual({ kind: 'initials', letters: 'KM', color: '#0e9f8e' })
    })

    it('reads back initials that are not in the Latin alphabet, and a brand without a colour', () => {
        expect(portraitOfSlug(slugOf(whiteLabelPortraitUrl({ imageUrl: null, name: 'Élodie', color: null }, ORIGIN)))).toEqual({ kind: 'initials', letters: 'É', color: null })
    })

    it('leaves out a word that opens on an emoji or a sign, so the address still reads back', () => {
        expect(portraitOfSlug(slugOf(whiteLabelPortraitUrl({ imageUrl: null, name: '🚀 Launch', color: null }, ORIGIN)))).toEqual({ kind: 'initials', letters: 'L', color: null })
        expect(portraitOfSlug(slugOf(whiteLabelPortraitUrl({ imageUrl: null, name: '(Sales) Bot', color: null }, ORIGIN)))).toEqual({ kind: 'initials', letters: 'B', color: null })
        expect(portraitOfSlug(slugOf(whiteLabelPortraitUrl({ imageUrl: null, name: '🚀', color: null }, ORIGIN)))).toEqual({ kind: 'initials', letters: '?', color: null })
    })

    it.each(['initials', 'initials-KM', 'initials-KMX-0e9f8e', 'initials-K%3C-0e9f8e', 'initials-KM-teal', 'initials-KM-0e9f8e-x', 'initials-%E0-0e9f8e'])('refuses %j', slug => {
        expect(portraitOfSlug(slug)).toBeNull()
    })
})
