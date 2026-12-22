import { describe, expect, it } from 'vitest'
import { planLimitTone, updateConnectionSchema } from './connection.js'
import { CUSTOM_RETRY, customRetryPolicy, parseRetryField } from './custom-retry.js'

describe('planLimitTone', () => {
    it('warns from 75% and alarms from 90%', () => {
        expect([0, 74, 75, 89, 90, 100].map(planLimitTone)).toEqual(['brand', 'brand', 'warning', 'warning', 'destructive', 'destructive'])
    })
})

describe('customRetryPolicy', () => {
    it('leaves an endpoint without the setting as it was', () => {
        expect(customRetryPolicy({})).toBeNull()
        expect(customRetryPolicy({ retryAttempts: null, retryDelaySeconds: null })).toBeNull()
    })

    it('fills the field left empty with its default', () => {
        expect(customRetryPolicy({ retryAttempts: 10 })).toEqual({ attempts: 10, delayMs: 2_000 })
        expect(customRetryPolicy({ retryDelaySeconds: 30 })).toEqual({ attempts: 3, delayMs: 30_000 })
    })

    it('refuses a value out of its bounds', () => {
        expect(updateConnectionSchema.safeParse({ retryAttempts: 16 }).success).toBe(false)
        expect(updateConnectionSchema.safeParse({ retryAttempts: 2 }).success).toBe(false)
        expect(updateConnectionSchema.safeParse({ retryDelaySeconds: 61 }).success).toBe(false)
        expect(updateConnectionSchema.safeParse({ retryAttempts: 15, retryDelaySeconds: 60, retryLater: true }).success).toBe(true)
    })
})

describe('parseRetryField', () => {
    it('reads an empty field as the default and a value out of bounds as an edit in progress', () => {
        expect(['', '  ', '10', ' 1_5 ', '2', '16', '7.5', 'ten'].map(value => parseRetryField(value, CUSTOM_RETRY.attempts))).toEqual([null, null, 10, 15, undefined, undefined, undefined, undefined])
    })
})
