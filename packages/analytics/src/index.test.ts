import { describe, expect, it } from 'vitest'
import { parseAttribution, prefixedAttribution, toAttribution } from './index'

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
