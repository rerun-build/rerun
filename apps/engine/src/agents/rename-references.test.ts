import { describe, expect, it } from 'vitest'
import { handlesCalledIn, replaceDisplayName, replaceMention, replaceMentions } from './rename-references.js'

describe('replaceMention', () => {
    it('moves every mention of the old handle, whatever its case', () => {
        expect(replaceMention('Ask @scout, then @Scout again.', 'scout', 'ranger')).toBe('Ask @ranger, then @ranger again.')
    })

    it('leaves a longer handle and an email address alone', () => {
        expect(replaceMention('@scout_2 and team@scout.io', 'scout', 'ranger')).toBe('@scout_2 and team@scout.io')
    })

    it('leaves the bare word alone', () => {
        expect(replaceMention('the scout goes first', 'scout', 'ranger')).toBe('the scout goes first')
    })
})

describe('replaceMentions', () => {
    it('moves a handle written with a dash, and never a shorter one inside it', () => {
        expect(replaceMention('Ask @scout-copy.', 'scout-copy', 'ranger')).toBe('Ask @ranger.')
        const renames = new Map([
            ['scout', 'ranger'],
            ['scout-copy', 'penny'],
        ])
        expect(replaceMentions('@scout-copy, then @scout.', renames)).toBe('@penny, then @ranger.')
    })

    it('swaps handles without dragging one along with the other', () => {
        const renames = new Map([
            ['penny', 'scout'],
            ['scout', 'scout_2'],
        ])
        expect(replaceMentions('@penny, then @Scout.', renames)).toBe('@scout, then @scout_2.')
    })

    it('leaves a longer handle, an email address and everyone else alone', () => {
        expect(replaceMentions('@scout_2, team@scout.io, @atlas', new Map([['scout', 'ranger']]))).toBe('@scout_2, team@scout.io, @atlas')
    })
})

describe('handlesCalledIn', () => {
    it('reads the handles as call_agent does, never an email address', () => {
        expect(handlesCalledIn('Hand it to @Penny, write to team@scout.io, then @atlas_2.')).toEqual(['penny', 'atlas_2'])
    })
})

describe('replaceDisplayName', () => {
    it('replaces the name the soul was written with', () => {
        expect(replaceDisplayName('# Scout\n\nYou are Scout, an autonomous coworker.', 'Scout', 'Ranger')).toBe('# Ranger\n\nYou are Ranger, an autonomous coworker.')
    })

    it('only replaces the exact name as a whole word', () => {
        expect(replaceDisplayName('Scouting with the scout, Scouts and @Scout', 'Scout', 'Ranger')).toBe('Scouting with the scout, Scouts and @Scout')
    })

    it('handles names with accents and spaces', () => {
        expect(replaceDisplayName('You are Léa Martin.', 'Léa Martin', 'Léa Dupont')).toBe('You are Léa Dupont.')
    })
})
