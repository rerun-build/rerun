import { describe, expect, it } from 'vitest'
import { drawVariant, experimentProperties, parseExperimentCookie, serializeExperimentVariants } from './experiments'

describe('the hero scene test', () => {
    it('reads its arm back from the cookie, and ignores a retired test or an unknown arm', () => {
        expect(parseExperimentCookie('price1:b|hero_scene1:board')).toEqual({ hero_scene1: 'board' })
        expect(parseExperimentCookie('hero_scene1:bubbles')).toEqual({})
        expect(parseExperimentCookie(undefined)).toEqual({})
    })

    it('writes the arm the way it reads it', () => {
        expect(parseExperimentCookie(serializeExperimentVariants({ hero_scene1: 'classic' }))).toEqual({ hero_scene1: 'classic' })
    })

    it('draws one of its two scenes only', () => {
        const drawn = new Set(Array.from({ length: 200 }, () => drawVariant('hero_scene1')))
        expect(drawn).toEqual(new Set(['classic', 'board']))
    })

    it('tags the events with ab_hero_scene1', () => {
        expect(experimentProperties({ hero_scene1: 'board' })).toEqual({ ab_hero_scene1: 'board' })
    })
})
