import { parseAppLock, shouldLock, unlockResultOf } from './app-lock'

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}) }))

describe('parseAppLock', () => {
    it('stays off unless it was turned on', () => {
        expect(parseAppLock(null)).toEqual({ on: false, delay: 0 })
        expect(parseAppLock('{oops')).toEqual({ on: false, delay: 0 })
        expect(parseAppLock(JSON.stringify({ on: 'yes', delay: 42 }))).toEqual({ on: false, delay: 0 })
        expect(parseAppLock(JSON.stringify({ on: true, delay: 300 }))).toEqual({ on: true, delay: 300 })
    })
})

describe('shouldLock', () => {
    const left = 1_000_000

    it('locks on coming back once the delay is past', () => {
        expect(shouldLock({ on: true, delay: 300 }, left, left + 299_000)).toBe(false)
        expect(shouldLock({ on: true, delay: 300 }, left, left + 300_000)).toBe(true)
        expect(shouldLock({ on: true, delay: 0 }, left, left)).toBe(true)
    })

    it('never locks while it is off, nor when the app never left the screen', () => {
        expect(shouldLock({ on: false, delay: 0 }, left, left + 3_600_000)).toBe(false)
        expect(shouldLock({ on: true, delay: 0 }, null, left)).toBe(false)
    })
})

describe('unlockResultOf', () => {
    it('tells a cancel from a failure, a lockout and a phone that cannot unlock', () => {
        expect(unlockResultOf({ success: true })).toBe('unlocked')
        expect(unlockResultOf({ success: false, error: 'user_cancel' })).toBe('cancelled')
        expect(unlockResultOf({ success: false, error: 'authentication_failed' })).toBe('failed')
        expect(unlockResultOf({ success: false, error: 'lockout' })).toBe('lockout')
        expect(unlockResultOf({ success: false, error: 'not_enrolled' })).toBe('refused')
    })
})
