import { describe, expect, it } from 'vitest'
import { agentConfigSchema } from './agent.js'
import { siteAllows, siteOfInput } from './browser-sites.js'

describe('siteOfInput', () => {
    it.each([
        ['yorby.ai', 'yorby.ai'],
        ['  Yorby.AI ', 'yorby.ai'],
        ['https://www.Yorby.ai/app?x=1', 'yorby.ai'],
        ['http://app.robinreach.com/x', 'app.robinreach.com'],
        ['accounts.google.com', 'accounts.google.com'],
    ])('keeps %s as %s', (input, site) => {
        expect(siteOfInput(input)).toBe(site)
    })

    it.each(['', '   ', 'yorby', 'not a site', 'https://', 'yorby..ai', 'under_score.com'])('refuses %j', input => {
        expect(siteOfInput(input)).toBeNull()
    })
})

describe('siteAllows', () => {
    const sites = ['yorby.ai']

    it('opens every site when the list is empty', () => {
        expect(siteAllows([], 'robinreach.com')).toBe(true)
    })

    it('opens the site, its www and its subdomains', () => {
        expect(siteAllows(sites, 'yorby.ai')).toBe(true)
        expect(siteAllows(sites, 'www.yorby.ai')).toBe(true)
        expect(siteAllows(sites, 'app.yorby.ai')).toBe(true)
        expect(siteAllows(sites, 'App.Yorby.AI.')).toBe(true)
    })

    it('refuses another site, one that only ends with the same letters included', () => {
        expect(siteAllows(sites, 'robinreach.com')).toBe(false)
        expect(siteAllows(sites, 'evilyorby.ai')).toBe(false)
        expect(siteAllows(sites, 'yorby.ai.evil.com')).toBe(false)
    })
})

describe('browserAllowedSites', () => {
    it('defaults to no list, every site open', () => {
        expect(agentConfigSchema.parse({ name: 'scout' }).browserAllowedSites).toEqual([])
    })

    it('keeps only sites written the way the app saves them', () => {
        expect(agentConfigSchema.safeParse({ name: 'scout', browserAllowedSites: ['yorby.ai', 'app.robinreach.com'] }).success).toBe(true)
        expect(agentConfigSchema.safeParse({ name: 'scout', browserAllowedSites: ['https://yorby.ai/'] }).success).toBe(false)
        expect(agentConfigSchema.safeParse({ name: 'scout', browserAllowedSites: ['www.yorby.ai'] }).success).toBe(false)
    })
})
