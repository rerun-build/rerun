import { describe, expect, it } from 'vitest'
import { abandonTrigger, onboardingProfile, parseAttribution, prefixedAttribution, signupStep, toAttribution } from './index'

describe('parseAttribution', () => {
    it('keeps the known keys only, as trimmed strings', () => {
        expect(parseAttribution(JSON.stringify({ utm_source: ' meta ', twclid: 'x1', utm_term: 'dropped', gclid: 3, utm_content: '' }))).toEqual({ utm_source: 'meta', twclid: 'x1' })
    })

    it('reads nothing out of a broken or missing cookie', () => {
        expect(parseAttribution('{not json')).toEqual({})
        expect(parseAttribution('"meta"')).toEqual({})
        expect(parseAttribution(undefined)).toEqual({})
    })

    it('cuts a value short enough for a cookie and for Stripe metadata', () => {
        expect(parseAttribution(JSON.stringify({ fbclid: 'a'.repeat(900) })).fbclid).toHaveLength(255)
    })

    it('drops what is not a source: a button of the landing, the return from a sign-in', () => {
        expect(parseAttribution(JSON.stringify({ utm_source: 'landing_hero_cta' }))).toEqual({})
        expect(parseAttribution(JSON.stringify({ utm_source: 'landing_hero_cta', gclid: 'g1' }))).toEqual({ gclid: 'g1' })
        for (const host of ['accounts.google.com', 'appleid.apple.com']) expect(parseAttribution(JSON.stringify({ referrer_domain: host }))).toEqual({})
        expect(parseAttribution(JSON.stringify({ referrer_domain: 'www.google.com' }))).toEqual({ referrer_domain: 'www.google.com' })
    })

    it('drops what jsonb refuses: a control character, half of an emoji', () => {
        const attribution = toAttribution({ utm_source: 'a\u0000b\u007f', utm_content: `${'x'.repeat(254)}😀`, utm_campaign: 'spring\ud83d' })
        expect(attribution).toEqual({ utm_source: 'ab', utm_content: 'x'.repeat(254), utm_campaign: 'spring' })
        expect(JSON.stringify(attribution)).not.toMatch(/\\u(0000|d83d)/)
    })
})

describe('prefixedAttribution', () => {
    it('prefixes every key it is given', () => {
        expect(prefixedAttribution('last_', { utm_content: 'ad_b', fbclid: 'abc' })).toEqual({ last_utm_content: 'ad_b', last_fbclid: 'abc' })
    })
})

describe('onboardingProfile', () => {
    it('names every answer given', () => {
        expect(onboardingProfile({ sector: 'Bakery', industry: 'other', role: 'Founder / CEO', invites: 2 })).toEqual({ onboarding_sector: 'Bakery', onboarding_industry: 'other', onboarding_role: 'Founder / CEO', onboarding_invites: 2 })
    })

    it('leaves out a question not answered, so it never clears an earlier answer, but keeps no invitation as 0', () => {
        expect(onboardingProfile({ sector: null, industry: undefined, role: '', invites: 0 })).toEqual({ onboarding_invites: 0 })
    })
})

describe('abandonTrigger', () => {
    it('counts the tab going to the background before any code is sent', () => {
        expect(abandonTrigger('hidden', 'phone')).toBe('tab_hidden')
        expect(abandonTrigger('hidden', 'email')).toBe('tab_hidden')
    })

    it('ignores the tab going to the background while a code is out', () => {
        expect(abandonTrigger('hidden', 'phone_code')).toBeNull()
        expect(abandonTrigger('hidden', 'email_code')).toBeNull()
    })

    it('counts leaving the page at every step', () => {
        for (const step of ['phone', 'phone_code', 'email', 'email_code'] as const) expect(abandonTrigger('pagehide', step)).toBe('page_left')
    })

    it('counts closing the dialog at every step', () => {
        for (const step of ['phone', 'phone_code', 'email', 'email_code'] as const) expect(abandonTrigger('dismissed', step)).toBe('dismissed')
    })
})

describe('signupStep', () => {
    it('names the step after the method and whether its code is out', () => {
        expect(signupStep('phone')).toBe('phone')
        expect(signupStep('phone', true)).toBe('phone_code')
        expect(signupStep('email')).toBe('email')
        expect(signupStep('email', true)).toBe('email_code')
    })
})
