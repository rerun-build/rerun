import { describe, expect, it } from 'vitest'
import { experimentProperties, parseExperimentCookie, serializeExperimentVariants, STALE_EXPERIMENT_PROPERTIES } from './experiments'

describe('the landing tests, with the home title test running', () => {
    it('ignores the arm of a stopped test still in the cookie', () => {
        expect(parseExperimentCookie('price1:b|hero_scene1:board')).toEqual({})
        expect(parseExperimentCookie(undefined)).toEqual({})
    })

    it('keeps the arm of the home title test and drops a value it does not know', () => {
        expect(parseExperimentCookie('hero_scene1:board|hero_title1:team')).toEqual({ hero_title1: 'team' })
        expect(parseExperimentCookie('hero_title1:crew')).toEqual({})
    })

    it('writes and tags the arm of the home title test', () => {
        expect(serializeExperimentVariants({ hero_title1: 'coworkers' })).toBe('hero_title1:coworkers')
        expect(experimentProperties({ hero_title1: 'team' })).toEqual({ ab_hero_title1: 'team' })
        expect(serializeExperimentVariants({})).toBe('')
    })

    it('strips the bucket a returning visitor kept from the hero scene test', () => {
        expect(STALE_EXPERIMENT_PROPERTIES).toContain('ab_hero_scene1')
    })
})
