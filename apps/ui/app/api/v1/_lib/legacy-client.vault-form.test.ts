import { afterEach, describe, expect, it, vi } from 'vitest'

import { clientDrawsVaultForm } from './legacy-client'

const request = (client?: string) => new Request('https://app.rerun.build/api/chat/foreman/engine', { headers: client ? { 'x-rerun-client': client } : {} })

afterEach(() => vi.unstubAllEnvs())

describe('clientDrawsVaultForm', () => {
    it('draws it from the first build each platform names, and never while the platform names none', () => {
        vi.stubEnv('MOBILE_IOS_VAULT_FORM_BUILD', '96')
        vi.stubEnv('MOBILE_ANDROID_VAULT_FORM_BUILD', '')
        expect(clientDrawsVaultForm(request('ios/1.9.0 (96)'))).toBe(true)
        expect(clientDrawsVaultForm(request('ios/1.9.0 (95)'))).toBe(false)
        expect(clientDrawsVaultForm(request('android/1.9.0 (99)'))).toBe(false)
        expect(clientDrawsVaultForm(request())).toBe(false)
    })
})
