import { describe, expect, it, vi } from 'vitest'

const taken = vi.hoisted(() => new Set<string>())
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: async (_client: unknown, _table: string, _columns: unknown, { slug }: { slug: string }) => ({ data: taken.has(slug) ? { id: slug } : null, error: null }) }))

const { freeExpertSlug } = await import('./slug')

describe('freeExpertSlug', () => {
    it('gives the name, or the next one free', async () => {
        taken.add('ada').add('ada-2')
        expect(await freeExpertSlug({} as never, 'grace')).toBe('grace')
        expect(await freeExpertSlug({} as never, 'ada')).toBe('ada-3')
    })

    it.each(['program', 'unsubscribe'])('never gives the address of a page of the site (%s)', async base => {
        expect(await freeExpertSlug({} as never, base)).toBe(`${base}-2`)
    })
})
