import { generateObject } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LINEAR_BUDGET_MS } from '@/test/time-budget'
import { workActionPhrase } from './trial-phrases'

vi.mock('ai', () => ({ generateObject: vi.fn() }))
vi.mock('@/lib/ai/openrouter', () => ({ COPY_MODEL: 'model', hasOpenRouterKey: vi.fn(() => true), openrouter: vi.fn(() => 'model') }))

function modelWrites(phrase: string | null) {
    vi.mocked(generateObject).mockResolvedValue({ object: { phrase } } as never)
}

describe('workActionPhrase', () => {
    beforeEach(() => vi.clearAllMocks())

    it('gives the phrase without its markup or its trailing period', async () => {
        modelWrites('**reply** to your  new leads. ')
        expect(await workActionPhrase('We miss leads', 'Gmail', 'en')).toBe('reply to your new leads')
    })

    it('gives nothing for an empty source or a phrase over the limit', async () => {
        expect(await workActionPhrase('  ', 'Gmail', 'en')).toBeNull()
        modelWrites('a'.repeat(91))
        expect(await workActionPhrase('We miss leads', 'Gmail', 'en')).toBeNull()
    })

    it('reads a long answer of periods in one pass', async () => {
        modelWrites(`reply${'. '.repeat(50_000)}x`)
        const started = performance.now()
        await workActionPhrase('We miss leads', 'Gmail', 'en')
        expect(performance.now() - started).toBeLessThan(LINEAR_BUDGET_MS)
    })
})
