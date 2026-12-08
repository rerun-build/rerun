import { APICallError, RetryError } from 'ai'
import { describe, expect, it } from 'vitest'
import { serializeLoggedError } from './log-error.js'

const SYSTEM_PROMPT = 'You are Lead Scout, the coworker of Acme Studio.'
const USER_TEXT = 'Find the invoice Paul sent on Monday.'

function refusedCall(): APICallError {
    return new APICallError({
        message: 'Insufficient credits',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        requestBodyValues: { model: 'm', messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: USER_TEXT }], tools: [{ name: 'bash' }] },
        statusCode: 402,
        responseHeaders: { 'set-cookie': 'session=abc' },
        responseBody: `{"error":"Insufficient credits","echo":"${USER_TEXT}"}`,
    })
}

describe('serializeLoggedError', () => {
    it('keeps what tells a failed model call apart, without the request nor the raw answer', () => {
        const logged = serializeLoggedError(refusedCall())
        const line = JSON.stringify(logged)

        expect(logged).toMatchObject({ type: 'APICallError', message: 'Insufficient credits', statusCode: 402, url: 'https://openrouter.ai/api/v1/chat/completions' })
        expect(logged.stack).toContain('Insufficient credits')
        expect(line).not.toContain(SYSTEM_PROMPT)
        expect(line).not.toContain(USER_TEXT)
        expect(line).not.toContain('set-cookie')
    })

    it('holds the same back from every attempt of a call that was retried', () => {
        const retried = new RetryError({ message: 'Failed after 3 attempts. Last error: Insufficient credits', reason: 'maxRetriesExceeded', errors: [refusedCall(), refusedCall(), refusedCall()] })
        const line = JSON.stringify(serializeLoggedError(retried))

        expect(line).toContain('Failed after 3 attempts')
        expect(line).toContain('"statusCode":402')
        expect(line).not.toContain(SYSTEM_PROMPT)
        expect(line).not.toContain(USER_TEXT)
    })

    it('leaves an ordinary error as pino writes it, with its own properties', () => {
        const busy = Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' })

        expect(serializeLoggedError(busy)).toMatchObject({ type: 'Error', message: 'database is locked', code: 'SQLITE_BUSY' })
    })
})
