import { afterEach, describe, expect, it, vi } from 'vitest'

import { normalizeHostname } from '@/ee/lib/organizations/hostname'
import { LOGO_ACCEPT } from '@/lib/workspace/logo-input'
import { LINEAR_BUDGET_MS, elapsedMs } from '@/test/time-budget'

import { brandProblems, coworkerImageProblem, iconProblem, isHttpsUrl, readCredits, readHostname, readIcon, wholeCredits } from './input'
import type { BrandFields } from './types'

const FIELDS: BrandFields = { name: 'Nordlys', color: '#1668e3', supportEmail: 'help@nordlys.agency', docsUrl: 'https://help.nordlys.agency', termsUrl: '', privacyUrl: '', billingUrl: 'https://billing.stripe.com/p/login/nordlys' }

describe('readCredits', () => {
    it('reads whole credits through whatever separates the digits', () => {
        expect(readCredits('1,250')).toBe(1250)
        expect(readCredits('1 250')).toBe(1250)
        expect(readCredits('12 500')).toBe(12_500)
    })

    it('reads nothing as null and stops at nine digits', () => {
        expect(readCredits('')).toBeNull()
        expect(readCredits('abc')).toBeNull()
        expect(readCredits('-')).toBeNull()
        expect(readCredits('12345678901')).toBe(123_456_789)
    })
})

describe('wholeCredits', () => {
    it('is what can be moved out of a balance: the fraction stays', () => {
        expect(wholeCredits(96_000)).toBe(9)
        expect(wholeCredits(6_000)).toBe(0)
        expect(wholeCredits(100_000)).toBe(10)
    })
})

describe('readHostname', () => {
    it('reads a pasted address as its domain', () => {
        expect(readHostname(' HTTPS://App.Acme.com/login?x=1 ')).toEqual({ hostname: 'app.acme.com', problem: null })
        expect(readHostname('app.acme.com.')).toEqual({ hostname: 'app.acme.com', problem: null })
        expect(readHostname('app.acme.com:8443')).toEqual({ hostname: 'app.acme.com', problem: null })
    })

    it('refuses a bare domain, which cannot hold a CNAME', () => {
        expect(readHostname('acme.com')).toEqual({ hostname: 'acme.com', problem: 'apex' })
    })

    it('reads a bare domain where its records sit one label under it', () => {
        expect(readHostname('acme-pages.co.uk', { apex: true })).toEqual({ hostname: 'acme-pages.co.uk', problem: null })
        expect(readHostname('https://Wow.Senna.rocks/', { apex: true })).toEqual({ hostname: 'wow.senna.rocks', problem: null })
        expect(readHostname('acme', { apex: true }).problem).toBe('invalid')
    })

    it.each(['', 'acme', 'app..acme.com', '-app.acme.com', 'app_1.acme.com', '203.0.113.7', 'app.acme.c', 'a b.acme.com', '*.acme.com'])('refuses %j', value => {
        expect(readHostname(value).problem).toBe('invalid')
    })

    it('reads a long paste of separators in one pass', () => {
        expect(elapsedMs(() => readHostname(':'.repeat(100_000) + '\nx'))).toBeLessThan(LINEAR_BUDGET_MS)
        expect(elapsedMs(() => readHostname('a/'.repeat(50_000) + '\u2028x'))).toBeLessThan(LINEAR_BUDGET_MS)
    })

    it('cuts a pasted address where it did before', () => {
        const previous = (value: string) => {
            const hostname = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#:].*$/, '').replace(/\.$/, '')
            const name = normalizeHostname(hostname)
            if (!name) return { hostname, problem: 'invalid' }
            return { hostname: name, problem: name.split('.').length < 3 ? 'apex' : null }
        }
        const samples = ['app.acme.com\nwww.acme.com/x', 'app.acme.com/x\nwww.acme.com', 'https://app.acme.com:443/a?b#c', 'app.acme.com?x\r\n', 'a:b\u2028c.acme.com', 'app.acme.com.', '']
        for (const value of samples) expect(readHostname(value)).toEqual(previous(value))
    })
})

describe('brandProblems', () => {
    it('accepts a complete brand and one with only a name', () => {
        expect(brandProblems(FIELDS)).toEqual({})
        expect(brandProblems({ name: 'A', color: '', supportEmail: '', docsUrl: '', termsUrl: '', privacyUrl: '', billingUrl: '' })).toEqual({})
    })

    it.each(['', '   ', 'x'.repeat(41), 'Nord{lys}', 'Nord<lys', 'Nord#1', 'a|b'])('refuses the name %j', name => {
        expect(brandProblems({ ...FIELDS, name })).toEqual({ name: 'nameInvalid' })
    })

    it('refuses a half typed color, email and address', () => {
        expect(brandProblems({ ...FIELDS, color: '#12', supportEmail: 'help@', docsUrl: 'http://help.com', termsUrl: 'help.com', privacyUrl: 'javascript:alert(1)', billingUrl: 'http://pay.com' })).toEqual({ color: 'colorInvalid', supportEmail: 'emailInvalid', docsUrl: 'urlInvalid', termsUrl: 'urlInvalid', privacyUrl: 'urlInvalid', billingUrl: 'urlInvalid' })
    })

    it('only takes https', () => {
        expect(isHttpsUrl('https://acme.com')).toBe(true)
        expect(isHttpsUrl('ftp://acme.com')).toBe(false)
    })

    it('refuses what the database would: a link not written https://, a name with a control character', () => {
        for (const link of ['HTTPS://acme.com', 'https:acme.com', 'http://acme.com']) expect(isHttpsUrl(link), link).toBe(false)
        expect(brandProblems({ ...FIELDS, name: 'Nord\u0007lys' })).toEqual({ name: 'nameInvalid' })
    })
})

describe('iconProblem', () => {
    const png = { type: 'image/png', size: 20_000 }
    it('takes a square of 512 px and up', () => {
        expect(iconProblem(png, 512, 512)).toBeNull()
        expect(iconProblem(png, 2048, 2048)).toBeNull()
    })

    it('says what is wrong', () => {
        expect(iconProblem(png, 512, 400)?.kind).toBe('notSquare')
        expect(iconProblem(png, 511, 511)?.kind).toBe('tooSmall')
        expect(iconProblem({ ...png, size: 9 * 1024 * 1024 }, 512, 512)?.kind).toBe('tooLarge')
        expect(iconProblem({ ...png, type: 'image/gif' }, 512, 512)?.kind).toBe('type')
    })

    it('takes a square vector of any size', () => {
        const svg = { type: 'image/svg+xml', size: 2_000 }
        expect(iconProblem(svg, 24, 24)).toBeNull()
        expect(iconProblem(svg, 48, 24)?.kind).toBe('notSquare')
        expect(iconProblem({ ...svg, size: 9 * 1024 * 1024 }, 24, 24)?.kind).toBe('tooLarge')
    })
})

describe('readIcon', () => {
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })
    const drawnAs = (naturalWidth: number, naturalHeight: number, decode = async () => {}) => vi.stubGlobal('Image', class { src = ''; naturalWidth = naturalWidth; naturalHeight = naturalHeight; decode = decode })
    afterEach(() => vi.unstubAllGlobals())

    it('measures a vector the way the page draws it', async () => {
        drawnAs(24, 24)
        await expect(readIcon(svg)).resolves.toBeNull()
        drawnAs(300, 150)
        await expect(readIcon(svg)).resolves.toEqual({ kind: 'notSquare', width: 300, height: 150 })
    })

    it('leaves a vector without a size of its own to the server', async () => {
        drawnAs(0, 0)
        await expect(readIcon(svg)).resolves.toBeNull()
    })

    it('refuses a vector the page cannot draw', async () => {
        drawnAs(0, 0, async () => { throw new Error('broken') })
        await expect(readIcon(svg)).resolves.toMatchObject({ kind: 'unreadable' })
    })
})

describe('coworkerImageProblem', () => {
    it('takes a vector only where a logo goes', () => {
        const svg = { type: 'image/svg+xml', size: 2_000 }
        expect(coworkerImageProblem(svg)).toBe('type')
        expect(coworkerImageProblem(svg, LOGO_ACCEPT)).toBeNull()
    })
})
