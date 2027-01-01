import { describe, expect, it } from 'vitest'

import { sameSite, siteOf, urlHost } from './index.js'

describe('siteOf', () => {
    it('names the site, without www., userinfo nor port', () => {
        expect(siteOf('https://www.Stripe.com/docs')).toBe('stripe.com')
        expect(siteOf('https://stripe.com@evil.example/keys')).toBe('evil.example')
        expect(siteOf('http://localhost:3000/x')).toBe('localhost')
    })

    it('names nothing out of a text that is not an address', () => {
        expect(siteOf('stripe.com')).toBeNull()
        expect(siteOf('')).toBeNull()
    })
})

describe('urlHost', () => {
    it('keeps the port and www., and answers null for what does not parse', () => {
        expect(urlHost('https://www.stripe.com:8443/x')).toBe('www.stripe.com:8443')
        expect(urlHost('stripe.com')).toBeNull()
        expect(urlHost(null)).toBeNull()
    })
})

describe('sameSite', () => {
    it('reads www. and the bare domain as one site, and a subdomain as another', () => {
        expect(sameSite(new URL('https://www.stripe.com/a'), new URL('http://Stripe.com:8080/b'))).toBe(true)
        expect(sameSite(new URL('https://docs.stripe.com'), new URL('https://stripe.com'))).toBe(false)
    })
})
