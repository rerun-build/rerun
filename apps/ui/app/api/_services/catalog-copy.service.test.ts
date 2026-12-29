import { beforeEach, describe, expect, it, vi } from 'vitest'

import { selectMany } from '@/supabase/supabase-helpers'
import { getCatalogCopy } from './catalog-copy.service'
import { catalogRows } from './catalog-rows.service'

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: vi.fn() }))
vi.mock('./catalog-rows.service', () => ({ catalogRows: vi.fn() }))

const row = (slug: string, rank: number | null = null) => ({ slug, featured_rank: rank, can: `Use ${slug}`, summary_i18n: { fr: slug }, can_i18n: null })

beforeEach(() => {
    vi.mocked(catalogRows).mockResolvedValue([row('gmail', 1), row('notion')] as never)
    vi.mocked(selectMany).mockReset().mockResolvedValue({ data: [row('retired')], error: null } as never)
})

describe('getCatalogCopy', () => {
    it('takes the services offered from memory', async () => {
        const copy = await getCatalogCopy(['gmail'])
        expect([...copy]).toEqual([['gmail', { featuredRank: 1, can: 'Use gmail', summaryI18n: { fr: 'gmail' }, canI18n: {} }]])
        expect(selectMany).not.toHaveBeenCalled()
    })

    it('reads a service no longer offered, still installed somewhere', async () => {
        const copy = await getCatalogCopy(['gmail', 'retired'])
        expect([...copy.keys()]).toEqual(['gmail', 'retired'])
        expect(vi.mocked(selectMany).mock.calls[0][3]).toEqual({ slug: { in: ['retired'] } })
    })

    it('shows the apps without their sentences when nothing can be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(catalogRows).mockRejectedValue(new Error('timeout'))
        vi.mocked(selectMany).mockResolvedValue({ data: null, error: { message: 'timeout' } } as never)
        await expect(getCatalogCopy(['gmail'])).resolves.toEqual(new Map())
    })
})
