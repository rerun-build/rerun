import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { sessionOriginRefusal } from './session-origin'

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    warn.mockRestore()
})

const SESSION = 'sb-abcd-auth-token=base64-session'
const CHUNKED_SESSION = 'rerun-theme=dark; sb-abcd-auth-token.0=part'

function request(method: string, headers: Record<string, string>) {
    return new Request('https://app.rerun.build/api/chat', { method, headers })
}

const refused = (method: string, headers: Record<string, string>) => sessionOriginRefusal(request(method, headers))?.status ?? null

describe('sessionOriginRefusal', () => {
    it('refuses a write that carries the session and comes from another origin', () => {
        expect(refused('POST', { cookie: SESSION, 'sec-fetch-site': 'same-site' })).toBe(403)
        expect(refused('DELETE', { cookie: CHUNKED_SESSION, 'sec-fetch-site': 'cross-site' })).toBe(403)
        expect(refused('PATCH', { cookie: SESSION, origin: 'https://other.rerun.build' })).toBe(403)
        expect(refused('PUT', { cookie: SESSION, origin: 'null' })).toBe(403)
    })

    it('answers in a shape no cache keeps', () => {
        const res = sessionOriginRefusal(request('POST', { cookie: SESSION, 'sec-fetch-site': 'same-site' }))
        expect(res?.headers.get('cache-control')).toBe('no-store')
    })

    it('logs a refusal with where it came from, never the session', () => {
        refused('POST', { cookie: SESSION, 'sec-fetch-site': 'same-site', origin: 'https://other.rerun.build' })

        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn).toHaveBeenCalledWith('[session-origin] write refused', { method: 'POST', path: '/api/chat', fetchSite: 'same-site', origin: 'other.rerun.build', host: 'app.rerun.build' })
        expect(JSON.stringify(warn.mock.calls)).not.toContain('base64-session')
    })

    it('logs an opaque origin as such', () => {
        refused('PUT', { cookie: SESSION, origin: 'null' })

        expect(warn).toHaveBeenCalledWith('[session-origin] write refused', expect.objectContaining({ fetchSite: null, origin: 'null' }))
    })

    it('logs nothing for what it lets through', () => {
        refused('POST', { cookie: SESSION, 'sec-fetch-site': 'same-origin' })
        refused('GET', { cookie: SESSION, 'sec-fetch-site': 'cross-site' })
        refused('POST', { 'sec-fetch-site': 'cross-site' })

        expect(warn).not.toHaveBeenCalled()
    })

    it('lets the app’s own writes through', () => {
        expect(refused('POST', { cookie: SESSION, 'sec-fetch-site': 'same-origin' })).toBeNull()
        expect(refused('POST', { cookie: SESSION, 'sec-fetch-site': 'none' })).toBeNull()
        expect(refused('POST', { cookie: SESSION, origin: 'https://app.rerun.build' })).toBeNull()
    })

    it('reads the host behind a proxy that forwards it', () => {
        const forwarded = new Request('http://rerun:3000/api/chat', { method: 'POST', headers: { 'x-forwarded-host': 'rerun.example.org', cookie: SESSION, origin: 'https://rerun.example.org' } })
        expect(sessionOriginRefusal(forwarded)).toBeNull()
    })

    it('keeps reads, links and redirects whatever their origin', () => {
        expect(refused('GET', { cookie: SESSION, 'sec-fetch-site': 'same-site' })).toBeNull()
        expect(refused('HEAD', { cookie: SESSION, 'sec-fetch-site': 'cross-site' })).toBeNull()
        expect(refused('OPTIONS', { cookie: SESSION, origin: 'https://other.rerun.build' })).toBeNull()
    })

    it('leaves alone what no browser session signs', () => {
        expect(refused('POST', { 'sec-fetch-site': 'cross-site', origin: 'https://provider.example' })).toBeNull()
        expect(refused('POST', { cookie: 'rerun-theme=dark', 'sec-fetch-site': 'same-site' })).toBeNull()
        expect(refused('POST', { cookie: SESSION, authorization: 'Bearer token', 'sec-fetch-site': 'same-site' })).toBeNull()
        expect(refused('POST', { cookie: SESSION })).toBeNull()
    })
})
