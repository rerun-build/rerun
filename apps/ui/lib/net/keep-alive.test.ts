import { describe, expect, it } from 'vitest'
import { poolOptionsFor } from './keep-alive'

describe('poolOptionsFor', () => {
    const longLived = new Set(['https://project.supabase.co'])

    it('keeps the connections to Supabase open for a minute', () => {
        expect(poolOptionsFor('https://project.supabase.co', longLived, { connections: 4 })).toEqual({ connections: 4, keepAliveTimeout: 60_000 })
    })

    it('leaves every other host on the defaults', () => {
        const options = { connections: 4 }
        expect(poolOptionsFor('https://api.stripe.com', longLived, options)).toBe(options)
    })
})
