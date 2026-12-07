import { describe, expect, it } from 'vitest'
import { cachesBriefly } from './context.js'

describe('cachesBriefly', () => {
    it('keeps a five-minute cache for the runs nobody waits on, and the hour for a person or a job', () => {
        expect(cachesBriefly({ source: 'schedule', slug: 'digest' } as never)).toBe(true)
        expect(cachesBriefly({ source: 'trigger', slug: 'hook' } as never)).toBe(true)
        expect(cachesBriefly({ source: 'checkin' } as never)).toBe(true)
        expect(cachesBriefly({ source: 'chat', calledBy: { id: 'a', name: 'A' } } as never)).toBe(true)
        expect(cachesBriefly({ source: 'chat' })).toBe(false)
        expect(cachesBriefly({ source: 'job' } as never)).toBe(false)
    })
})
