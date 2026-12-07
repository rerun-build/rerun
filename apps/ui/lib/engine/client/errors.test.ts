import { afterEach, describe, expect, it, vi } from 'vitest'

import { EngineRequestError, engineErrorBody, engineRefusal, jsonObjectOf } from './errors'
import { refusedRequest, request } from './http'

afterEach(() => vi.unstubAllGlobals())

describe('jsonObjectOf', () => {
    it('reads a JSON object and nothing else', () => {
        expect(jsonObjectOf('{"error":"x"}')).toEqual({ error: 'x' })
        expect(jsonObjectOf('[1]')).toBeNull()
        expect(jsonObjectOf('Not Found')).toBeNull()
        expect(jsonObjectOf('{broken}')).toBeNull()
    })
})

describe('a refused request', () => {
    it('carries its method, its path and the body the engine answered, read once', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ error: 'locked', code: 'secrets_locked' }, { status: 503 }))
        )
        const err = await request({ baseUrl: 'https://engine.test', apiKey: null }, '/connections', { method: 'GET' }, () => null).catch((e: unknown) => e)
        expect(err).toBeInstanceOf(EngineRequestError)
        expect(err).toMatchObject({ status: 503, method: 'GET', path: '/connections', body: { error: 'locked', code: 'secrets_locked' } })
        expect(engineErrorBody(err)).toEqual({ error: 'locked', code: 'secrets_locked' })
        expect(engineRefusal(err)).toBe('locked')
    })

    it('leaves the body out of the message when asked, and keeps it on the error', async () => {
        const err = await refusedRequest(Response.json({ error: 'gone' }, { status: 500 }), 'GET', '/doctor', { quoteBody: false })
        expect(err.message).toBe('rerun-engine GET /doctor failed: 500')
        expect(err.body).toEqual({ error: 'gone' })
    })

    it('reads a body that is no JSON object as none, without falling back on the message', async () => {
        const err = await refusedRequest(new Response('{"error":"x"} trailing', { status: 400 }), 'POST', '/x')
        expect(err.body).toBeNull()
        expect(engineErrorBody(err)).toBeNull()
    })
})
