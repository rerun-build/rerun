import { describe, expect, it } from 'vitest'
import { campaignPropertiesOf, isPaidVisit, visitSource, visitTemperature } from './visit'

describe('visitSource', () => {
    it.each([
        [{ utmSource: 'Facebook' }, 'meta'],
        [{ utmSource: 'ig' }, 'meta'],
        [{ utmSource: 'youtube' }, 'youtube'],
        [{ utmSource: 'twitter' }, 'x'],
        [{ utmSource: 'linkedin' }, 'linkedin'],
        [{ utmSource: 'google' }, 'google'],
        [{ utmSource: 'newsletter' }, 'other'],
        [{ clickParam: 'gclid' }, 'google'],
        [{ clickParam: 'fbclid' }, 'meta'],
        [{ clickParam: 'ttclid' }, 'other'],
        [{ referrerDomain: 'l.facebook.com' }, 'meta'],
        [{ referrerDomain: 'www.youtube.com' }, 'youtube'],
        [{ referrerDomain: 't.co' }, 'x'],
        [{ referrerDomain: 'www.linkedin.com' }, 'linkedin'],
        [{ referrerDomain: 'www.google.fr' }, 'google'],
        [{ referrerDomain: 'news.ycombinator.com' }, 'other'],
        [{}, 'direct'],
    ] as const)('%o is %s', (signal, source) => {
        expect(visitSource(signal)).toBe(source)
    })

    it('trusts the campaign over the referrer', () => {
        expect(visitSource({ utmSource: 'youtube', referrerDomain: 'www.google.com' })).toBe('youtube')
    })

    it('falls back on the click id, then the referrer, for a source it does not know', () => {
        expect(visitSource({ utmSource: 'an', clickParam: 'fbclid' })).toBe('meta')
        expect(visitSource({ utmSource: 'google_ads', referrerDomain: 'www.google.com' })).toBe('google')
    })

    it('never reads a name off the prototype', () => {
        expect(visitSource({ utmSource: 'constructor' })).toBe('other')
        expect(visitSource({ clickParam: 'toString' })).toBe('other')
    })
})

describe('isPaidVisit', () => {
    it('is paid with an ad click id or a paid medium', () => {
        expect(isPaidVisit({ clickParam: 'gclid' })).toBe(true)
        expect(isPaidVisit({ utmMedium: 'CPC' })).toBe(true)
        expect(isPaidVisit({ utmMedium: 'paid_social' })).toBe(true)
        expect(isPaidVisit({ utmMedium: 'badge' })).toBe(false)
        expect(isPaidVisit({})).toBe(false)
    })

    it('takes a bare fbclid for an organic Meta link', () => {
        expect(isPaidVisit({ clickParam: 'fbclid' })).toBe(false)
        expect(isPaidVisit({ clickParam: 'fbclid', utmMedium: 'paid_social' })).toBe(true)
    })
})

describe('visitTemperature', () => {
    it('is cold only for a first visit from a paid ad that does not retarget', () => {
        expect(visitTemperature({ number: 1, paid: true })).toBe('cold')
        expect(visitTemperature({ number: 1, paid: true, campaign: 'Retargeting_Dec' })).toBe('warm')
        expect(visitTemperature({ number: 2, paid: true })).toBe('warm')
        expect(visitTemperature({ number: 1, paid: false })).toBe('warm')
    })
})

describe('campaignPropertiesOf', () => {
    it('keeps the utm_* and click ids of the URL, and nothing else', () => {
        expect(campaignPropertiesOf('https://rerun.build/?utm_source=x&utm_medium=cpc&gclid=g&template=a&utm_term=')).toEqual({ utm_source: 'x', utm_medium: 'cpc', gclid: 'g' })
        expect(campaignPropertiesOf('https://rerun.build/?gad_source=1&gbraid=b&constructor=x')).toEqual({ gad_source: '1', gbraid: 'b' })
        expect(campaignPropertiesOf('https://rerun.build/pricing')).toEqual({})
        expect(campaignPropertiesOf(undefined)).toEqual({})
    })
})
