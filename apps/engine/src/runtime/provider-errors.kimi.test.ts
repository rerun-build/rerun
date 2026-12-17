import { describe, expect, it } from 'vitest'
import { KIMI_CLIENT_REFUSED, KIMI_CONCURRENCY, KIMI_LIMIT, KIMI_MODEL_NOT_IN_PLAN, KIMI_NO_PLAN, RUN_ERROR_CODES, type RunErrorCode } from '@rerun/contracts'
import { KIMI_CONTEXT_WINDOW, KIMI_SIGN_IN_REFUSED } from '../agents/kimi-stream.js'
import { classifyProviderError, isPassingFailure } from './provider-errors.js'

// What a Kimi run fails with once `kimiFailureSentence` rewrote Kimi's refusal, and the two answers it
// passes on in Kimi's words; what the engine does next follows from the code.
const CASES: Array<[string, string, RunErrorCode | null]> = [
    ['a spent window pauses the runs until its reset', `${KIMI_LIMIT}: 5-hour window · resets Dec 18, 3:00 PM UTC`, RUN_ERROR_CODES.usageLimit],
    ['a spent month too', `${KIMI_LIMIT}: monthly window`, RUN_ERROR_CODES.usageLimit],
    ['a model outside the tier is set aside', `${KIMI_MODEL_NOT_IN_PLAN} \`kimi/k3.1-pro-highspeed\``, RUN_ERROR_CODES.modelNotInPlan],
    ['an account without Kimi Code reads as a plan to take', KIMI_NO_PLAN, RUN_ERROR_CODES.usageLimit],
    ['a refused sign-in asks for a new one', KIMI_SIGN_IN_REFUSED, RUN_ERROR_CODES.unauthorized],
    ['a conversation too long is compacted', KIMI_CONTEXT_WINDOW, RUN_ERROR_CODES.contextWindow],
    ['the account held to fewer requests is neither retried nor handed over', KIMI_CONCURRENCY, null],
    ['a CLI version Kimi refuses is neither retried nor handed over', KIMI_CLIENT_REFUSED, null],
    ['a busy Kimi is retried', "429 We're receiving too many requests, please try again later", RUN_ERROR_CODES.overloaded],
    ['an engine overloaded is retried', 'The engine is currently overloaded, please try again later', RUN_ERROR_CODES.overloaded],
]

describe('what a Kimi run fails with', () => {
    it.each(CASES)('%s', (_case, message, code) => {
        expect(classifyProviderError('kimi', new Error(message))).toBe(code)
    })

    it('hands only a busy Kimi over to a backup', () => {
        expect(isPassingFailure(classifyProviderError('kimi', new Error(KIMI_CONCURRENCY)))).toBe(false)
        expect(isPassingFailure(classifyProviderError('kimi', new Error('The engine is currently overloaded')))).toBe(true)
    })
})
