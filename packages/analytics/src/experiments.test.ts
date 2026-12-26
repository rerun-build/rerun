import { describe, expect, it } from 'vitest'
import { experimentProperties, parseExperimentCookie, serializeExperimentVariants, STALE_EXPERIMENT_PROPERTIES } from './experiments'

describe('the landing tests, once the hero scene test stopped', () => {
    it('ignores the arm of a stopped test still in the cookie', () => {
        expect(parseExperimentCookie('price1:b|hero_scene1:board')).toEqual({})
        expect(parseExperimentCookie(undefined)).toEqual({})
    })

    it('writes and tags nothing while no test runs', () => {
        expect(serializeExperimentVariants({})).toBe('')
        expect(experimentProperties({})).toEqual({})
    })

    it('strips the bucket a returning visitor kept from the hero scene test', () => {
        expect(STALE_EXPERIMENT_PROPERTIES).toContain('ab_hero_scene1')
    })
})
