import { describe, expect, it } from 'vitest'

import { withQuery } from './with-query'

describe('withQuery', () => {
    const params = new URLSearchParams({ response_type: 'code', scope: 'read write' })

    it('opens the query of an address that has none', () => {
        expect(withQuery('https://as.example/authorize', params)).toBe('https://as.example/authorize?response_type=code&scope=read+write')
    })

    it('adds to the query an address already carries', () => {
        expect(withQuery('https://as.example/authorize?tenant=acme', params)).toBe('https://as.example/authorize?tenant=acme&response_type=code&scope=read+write')
    })
})
