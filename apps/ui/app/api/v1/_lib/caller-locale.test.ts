import { describe, expect, it } from 'vitest'

import { callerLocale } from './caller-locale'

const call = (headers: Record<string, string>) => new Request('https://app.rerun.build/api/v1/rewind/card', { headers })

describe('the language of whoever calls', () => {
    it('takes the account first, then the device cookie, then the language the client names', () => {
        const headers = { cookie: 'sb-x-auth-token=abc; NEXT_LOCALE=de; other=1', 'accept-language': 'fr' }
        expect(callerLocale(call(headers), { userLocale: 'es' })).toBe('es')
        expect(callerLocale(call(headers), { userLocale: null })).toBe('de')
        expect(callerLocale(call({ 'accept-language': 'fr' }), { userLocale: null })).toBe('fr')
        expect(callerLocale(call({}), { userLocale: null })).toBe('en')
    })
})
