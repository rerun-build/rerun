import { describe, expect, it } from 'vitest'

import { framingAllowed } from './framing'

const APP = 'https://app.rerun.build'

function allowed(headers: Record<string, string>, appOrigin = APP): boolean {
    return framingAllowed(new Headers(headers), appOrigin)
}

describe('framingAllowed', () => {
    it('lets a site without a framing header be shown', () => {
        expect(allowed({})).toBe(true)
        expect(allowed({ 'content-security-policy': "default-src 'self'" })).toBe(true)
    })

    it('refuses a site that sends X-Frame-Options', () => {
        expect(allowed({ 'x-frame-options': 'DENY' })).toBe(false)
        expect(allowed({ 'x-frame-options': 'SAMEORIGIN' })).toBe(false)
        expect(allowed({ 'x-frame-options': 'ALLOW-FROM https://example.com' })).toBe(false)
    })

    it('reads frame-ancestors before X-Frame-Options', () => {
        expect(allowed({ 'content-security-policy': 'frame-ancestors *', 'x-frame-options': 'DENY' })).toBe(true)
        expect(allowed({ 'content-security-policy': "frame-ancestors 'none'" })).toBe(false)
        expect(allowed({ 'content-security-policy': "frame-ancestors 'self'" })).toBe(false)
    })

    it('matches the app against the listed sources', () => {
        expect(allowed({ 'content-security-policy': "default-src 'self'; frame-ancestors 'self' https://app.rerun.build" })).toBe(true)
        expect(allowed({ 'content-security-policy': 'frame-ancestors *.rerun.build' })).toBe(true)
        expect(allowed({ 'content-security-policy': 'frame-ancestors https:' })).toBe(true)
        expect(allowed({ 'content-security-policy': 'frame-ancestors https://other.example' })).toBe(false)
        expect(allowed({ 'content-security-policy': 'frame-ancestors http://app.rerun.build' })).toBe(false)
        expect(allowed({ 'content-security-policy': 'frame-ancestors localhost:3000' }, 'http://localhost:3000')).toBe(true)
        expect(allowed({ 'content-security-policy': 'frame-ancestors localhost:4000' }, 'http://localhost:3000')).toBe(false)
    })

    it('enforces every policy sent', () => {
        expect(allowed({ 'content-security-policy': "frame-ancestors *, frame-ancestors 'none'" })).toBe(false)
    })
})
