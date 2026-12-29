import { describe, expect, it } from 'vitest'

import { customEndpointKeys, customHeadersOf } from './custom-provider.js'

describe('customEndpointKeys', () => {
    it('stores the key and each header under its trimmed name, read back as they were given', () => {
        const keys = customEndpointKeys('sk-local', { ' X-Tenant ': 'acme' })
        expect(keys).toEqual({ CUSTOM_API_KEY: 'sk-local', 'CUSTOM_HEADER_X-Tenant': 'acme' })
        expect(customHeadersOf(keys)).toEqual({ 'X-Tenant': 'acme' })
    })

    it('leaves the key out when the server takes none', () => {
        expect(customEndpointKeys('', {})).toEqual({})
        expect(customEndpointKeys(undefined, {})).toEqual({})
    })
})
