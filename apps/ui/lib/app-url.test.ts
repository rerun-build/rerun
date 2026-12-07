import { afterEach, describe, expect, it, vi } from 'vitest'

import { appUrl, notificationUrl } from './app-url'

describe('appUrl', () => {
    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('drops the trailing slash of the configured address', () => {
        vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rerun.example.com//')
        expect(appUrl()).toBe('https://rerun.example.com')
    })

    it('falls back on Rerun Cloud when the variable is unset or empty', () => {
        vi.stubEnv('NEXT_PUBLIC_APP_URL', '')
        expect(appUrl()).toBe('https://app.rerun.build')
        vi.stubEnv('NEXT_PUBLIC_APP_URL', undefined)
        expect(appUrl()).toBe('https://app.rerun.build')
    })
})

describe('notificationUrl', () => {
    it('opens the board on the notification', () => {
        expect(notificationUrl('n 1', 'https://app.test')).toBe('https://app.test/?notification=n%201')
    })
})
