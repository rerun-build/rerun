import { describe, expect, it } from 'vitest'
import { decideBrowserNavigation, decideNavigation, decideWindowOpen, isInsecureServer, isPageOf, isPaymentPage, isWebUrl, normalizeServerUrl } from '../src/main/url-policy'

const SERVER = 'https://app.rerun.build'

describe('decideNavigation', () => {
    it('keeps the server’s own pages in the window', () => {
        expect(decideNavigation('https://app.rerun.build/', SERVER)).toBe('stay')
        expect(decideNavigation('https://app.rerun.build/auth?next=/x', SERVER)).toBe('stay')
    })

    it('sends the rest of the web to the browser', () => {
        expect(decideNavigation('https://checkout.stripe.com/c/pay', SERVER)).toBe('external')
        expect(decideNavigation('http://example.com', SERVER)).toBe('external')
        expect(decideNavigation('mailto:hello@rerun.build', SERVER)).toBe('external')
    })

    it('treats a look-alike host or another port as another site', () => {
        expect(decideNavigation('https://app.rerun.build.evil.com/', SERVER)).toBe('external')
        expect(decideNavigation('https://app.rerun.build:8443/', SERVER)).toBe('external')
        expect(decideNavigation('http://app.rerun.build/', SERVER)).toBe('external')
    })

    it('goes nowhere for local files, scripts and other apps’ schemes', () => {
        expect(decideNavigation('file:///etc/passwd', SERVER)).toBe('deny')
        expect(decideNavigation('javascript:alert(1)', SERVER)).toBe('deny')
        expect(decideNavigation('rerun-shell://app/server.html', SERVER)).toBe('deny')
        expect(decideNavigation('smb://share/x', SERVER)).toBe('deny')
        expect(decideNavigation('not a url', SERVER)).toBe('deny')
    })
})

describe('decideWindowOpen', () => {
    it('keeps sign-in popups and the server’s pages in a child window of the same session', () => {
        expect(decideWindowOpen('about:blank', SERVER)).toBe('child')
        expect(decideWindowOpen('', SERVER)).toBe('child')
        expect(decideWindowOpen('https://app.rerun.build/published-auth?slug=x', SERVER)).toBe('child')
    })

    it('opens other sites in the browser and drops the rest', () => {
        expect(decideWindowOpen('https://docs.rerun.build', SERVER)).toBe('external')
        expect(decideWindowOpen('file:///tmp/x', SERVER)).toBe('deny')
    })
})

describe('normalizeServerUrl', () => {
    it('keeps the origin and adds https when the scheme is missing', () => {
        expect(normalizeServerUrl('rerun.example.com')).toBe('https://rerun.example.com')
        expect(normalizeServerUrl(' https://rerun.example.com/some/path?x=1 ')).toBe('https://rerun.example.com')
        expect(normalizeServerUrl('http://localhost:3050')).toBe('http://localhost:3050')
    })

    it('refuses what is not an http server', () => {
        expect(normalizeServerUrl('')).toBeNull()
        expect(normalizeServerUrl('ftp://rerun.example.com')).toBeNull()
        expect(normalizeServerUrl('javascript:alert(1)')).toBeNull()
        expect(normalizeServerUrl('https://user:pass@rerun.example.com')).toBeNull()
    })
})

describe('isInsecureServer', () => {
    it('only accepts plain http on this machine', () => {
        expect(isInsecureServer('http://rerun.example.com')).toBe(true)
        expect(isInsecureServer('http://localhost:3050')).toBe(false)
        expect(isInsecureServer('http://127.0.0.1:3050')).toBe(false)
        expect(isInsecureServer('https://rerun.example.com')).toBe(false)
    })
})

describe('isPaymentPage', () => {
    it('knows Stripe’s hosted pages and nothing else', () => {
        expect(isPaymentPage('https://checkout.stripe.com/c/pay/cs_test_123')).toBe(true)
        expect(isPaymentPage('https://connect.stripe.com/setup/e/acct_1/abc')).toBe(true)
        expect(isPaymentPage('http://checkout.stripe.com/c/pay')).toBe(false)
        expect(isPaymentPage('https://checkout.stripe.com.evil.com/c/pay')).toBe(false)
        expect(isPaymentPage('https://dashboard.stripe.com/')).toBe(false)
    })
})

describe('decideBrowserNavigation', () => {
    it('keeps the web in Rerun’s browser', () => {
        expect(decideBrowserNavigation('https://stripe.com/pricing', SERVER)).toBe('stay')
        expect(decideBrowserNavigation('http://intranet.example.com/q4', SERVER)).toBe('stay')
        expect(decideBrowserNavigation('https://stripe.com/pricing', null)).toBe('stay')
    })

    it('sends a page of the server back to the app’s window', () => {
        expect(decideBrowserNavigation(`${SERVER}/agents/1`, SERVER)).toBe('app')
    })

    it('sends mail to the system and drops every other scheme', () => {
        expect(decideBrowserNavigation('mailto:hey@example.com', SERVER)).toBe('system')
        for (const target of ['javascript:alert(1)', 'file:///etc/passwd', 'rerun-shell://app/find', 'slack://open', 'not a url']) {
            expect(decideBrowserNavigation(target, SERVER)).toBe('deny')
        }
    })
})

describe('isWebUrl', () => {
    it('accepts http and https only', () => {
        expect(isWebUrl('https://example.com')).toBe(true)
        expect(isWebUrl('http://example.com')).toBe(true)
        expect(isWebUrl('mailto:hey@example.com')).toBe(false)
        expect(isWebUrl('javascript:alert(1)')).toBe(false)
    })
})

describe('isPageOf', () => {
    it('knows a page of the server by its path, whatever its query or hash', () => {
        expect(isPageOf('https://app.rerun.build/notch-island', SERVER, '/notch-island')).toBe(true)
        expect(isPageOf('https://app.rerun.build/notch-island?x=1#top', SERVER, '/notch-island')).toBe(true)
    })

    it('tells it from another page, another site or no URL at all', () => {
        expect(isPageOf('https://app.rerun.build/auth', SERVER, '/notch-island')).toBe(false)
        expect(isPageOf('https://app.rerun.build/notch-island/x', SERVER, '/notch-island')).toBe(false)
        expect(isPageOf('https://app.rerun.build.evil.com/notch-island', SERVER, '/notch-island')).toBe(false)
        expect(isPageOf('not a url', SERVER, '/notch-island')).toBe(false)
    })
})
