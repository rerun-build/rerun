import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { brandChangelogUrl, brandDocsUrl, brandTerms } from './links'

const agency = (links: Partial<Brand['links']> = {}): Brand => ({ ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', links: { docs: null, terms: null, privacy: null, billing: null, ...links } })

describe('brand links', () => {
    it('keeps the pages of Rerun', () => {
        expect(brandDocsUrl(RERUN_BRAND)).toBe('https://docs.rerun.build')
        expect(brandTerms(RERUN_BRAND)).toEqual({ terms: expect.stringMatching(/\/terms$/), privacy: expect.stringMatching(/\/privacy$/) })
    })

    it('never sends the client of an organization to a page of Rerun', () => {
        expect(brandDocsUrl(agency())).toBeNull()
        expect(brandDocsUrl({ ...agency(), appUrl: 'https://app.nordlys.example' })).toBe('https://app.nordlys.example/help')
        expect(brandTerms(agency())).toBeNull()
        expect(brandTerms(agency({ terms: 'https://nordlys.example/terms' }))).toBeNull()
    })

    it('leads to the changelog of the address people are on', () => {
        expect(brandChangelogUrl(RERUN_BRAND)).toMatch(/\/changelog$/)
        expect(brandChangelogUrl({ ...agency(), appUrl: 'https://app.nordlys.example' })).toBe('https://app.nordlys.example/changelog')
        expect(brandChangelogUrl(agency())).toBeNull()
    })

    it('links the pages of the organization', () => {
        expect(brandDocsUrl({ ...agency({ docs: 'https://help.nordlys.example' }), appUrl: 'https://app.nordlys.example' })).toBe('https://help.nordlys.example')
        expect(brandTerms(agency({ terms: 'https://n.example/t', privacy: 'https://n.example/p' }))).toEqual({ terms: 'https://n.example/t', privacy: 'https://n.example/p' })
    })
})
