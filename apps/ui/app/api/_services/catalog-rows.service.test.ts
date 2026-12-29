import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { selectAll } from '@/supabase/supabase-helpers'

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectAll: vi.fn() }))

const row = (slug: string) => ({ slug, name: slug, icon: null, category: 'crm', summary: '', manifest: { not: 'a manifest' }, featured_rank: null, can: null, summary_i18n: {}, can_i18n: {} })
const answer = (...slugs: string[]) => ({ data: slugs.map(row), error: null }) as never

let catalogRows: typeof import('./catalog-rows.service').catalogRows

beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    vi.mocked(selectAll).mockReset().mockResolvedValue(answer('gmail'))
    ;({ catalogRows } = await import('./catalog-rows.service'))
})

afterEach(() => {
    vi.useRealTimers()
})

describe('catalogRows', () => {
    it('reads the table once for everyone who asks at the same time, and after', async () => {
        await Promise.all([catalogRows(), catalogRows()])
        await catalogRows()
        expect(selectAll).toHaveBeenCalledTimes(1)
    })

    it('shows a service added since within five minutes', async () => {
        await catalogRows()
        vi.mocked(selectAll).mockResolvedValue(answer('gmail', 'notion'))
        vi.advanceTimersByTime(5 * 60_000)
        expect((await catalogRows()).map(service => service.slug)).toEqual(['gmail', 'notion'])
    })

    it('does not keep a read that failed', async () => {
        vi.mocked(selectAll).mockResolvedValueOnce({ data: null, error: new Error('timeout') } as never)
        await expect(catalogRows()).rejects.toThrow('timeout')
        await expect(catalogRows()).resolves.toHaveLength(1)
    })

    it('keeps a service whose manifest is not readable, without its manifest', async () => {
        expect(await catalogRows()).toEqual([expect.objectContaining({ slug: 'gmail', manifest: null })])
    })
})
