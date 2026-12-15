import { afterEach, describe, expect, it, vi } from 'vitest'
import { serverTiming, withServerTiming } from './server-timing'

describe('serverTiming', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('names each step and keeps the header to metric tokens', async () => {
        const timing = serverTiming()
        await timing.measure('auth', Promise.resolve(1))
        await timing.measure('engine call', async () => 2)
        expect(timing.header()).toMatch(/^auth;dur=\d+\.\d, engine_call;dur=\d+\.\d$/)
    })

    it('records a step that failed', async () => {
        const timing = serverTiming()
        await expect(timing.measure('auth', Promise.reject(new Error('no')))).rejects.toThrow('no')
        expect(timing.entries().map(entry => entry.name)).toEqual(['auth'])
    })

    it('adds the header outside production', async () => {
        vi.stubEnv('NODE_ENV', 'development')
        const timing = serverTiming()
        await timing.measure('auth', Promise.resolve())
        expect(withServerTiming(Response.json({}), timing, null).headers.get('server-timing')).toMatch(/^auth;dur=/)
    })

    it('keeps the durations from anyone but an admin in production', async () => {
        vi.stubEnv('NODE_ENV', 'production')
        vi.stubEnv('NEXT_PUBLIC_ADMIN_EMAILS', 'admin@example.com')
        const timing = serverTiming()
        await timing.measure('auth', Promise.resolve())
        expect(withServerTiming(Response.json({}), timing, 'someone@example.com').headers.get('server-timing')).toBeNull()
        expect(withServerTiming(Response.json({}), timing, null).headers.get('server-timing')).toBeNull()
        expect(withServerTiming(Response.json({}), timing, 'Admin@example.com').headers.get('server-timing')).toMatch(/^auth;dur=/)
    })

    it('copies a response whose headers cannot change', async () => {
        vi.stubEnv('NODE_ENV', 'development')
        const timing = serverTiming()
        await timing.measure('auth', Promise.resolve())
        const response = withServerTiming(Response.redirect('https://example.com/', 302), timing, null)
        expect(response.status).toBe(302)
        expect(response.headers.get('location')).toBe('https://example.com/')
        expect(response.headers.get('server-timing')).toMatch(/^auth;dur=/)
    })
})
