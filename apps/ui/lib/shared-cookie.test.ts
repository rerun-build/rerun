import { readCookie, sharedCookie, sharedCookieDomain, writeSharedCookie } from '@rerun/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('sharedCookieDomain', () => {
    it('shares a cookie across the hosts of rerun.build', () => {
        expect(sharedCookieDomain('rerun.build')).toBe('.rerun.build')
        expect(sharedCookieDomain('app.rerun.build')).toBe('.rerun.build')
        expect(sharedCookieDomain('App.Rerun.Build')).toBe('.rerun.build')
    })

    it('keeps it on its own host anywhere else, a white label address included', () => {
        expect(sharedCookieDomain('localhost')).toBeUndefined()
        expect(sharedCookieDomain('acme.rerun.work')).toBeUndefined()
        expect(sharedCookieDomain('agents.acme.com')).toBeUndefined()
        expect(sharedCookieDomain('notrerun.build')).toBeUndefined()
    })
})

describe('sharedCookie', () => {
    it('writes one set of attributes, Secure only over https', () => {
        expect(sharedCookie('rerun-theme', 'dark', 60, { hostname: 'app.rerun.build', https: true })).toBe('rerun-theme=dark; path=/; max-age=60; SameSite=Lax; domain=.rerun.build; Secure')
        expect(sharedCookie('rerun-theme', '', 0, { hostname: 'localhost', https: false })).toBe('rerun-theme=; path=/; max-age=0; SameSite=Lax')
    })
})

describe('writeSharedCookie and readCookie', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('do nothing without a document', () => {
        expect(() => writeSharedCookie('a', 'b', 1)).not.toThrow()
        expect(readCookie('a')).toBeUndefined()
    })

    it('write on the page and read back the decoded value', () => {
        const page = { cookie: 'other=1; rr_utm=a%20b' }
        vi.stubGlobal('document', page)
        vi.stubGlobal('location', { hostname: 'app.rerun.build', protocol: 'https:' })
        expect(readCookie('rr_utm')).toBe('a b')
        expect(readCookie('missing')).toBeUndefined()
        writeSharedCookie('rerun-consent', '1:granted', 10)
        expect(page.cookie).toBe('rerun-consent=1:granted; path=/; max-age=10; SameSite=Lax; domain=.rerun.build; Secure')
    })
})
