import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    getAdminEmail: vi.fn(),
    sessionLibraryScope: vi.fn(),
    libraryUseCases: vi.fn(),
    rankUseCases: vi.fn(),
}))
vi.mock('@/lib/auth/admin', () => ({ getAdminEmail: mocks.getAdminEmail }))
vi.mock('@/lib/templates/library-scope', () => ({
    libraryStatusesFor: (isAdmin: boolean) => (isAdmin ? ['published', 'unlisted', 'draft'] : ['published']),
    sessionLibraryScope: mocks.sessionLibraryScope,
}))
vi.mock('@/lib/templates/use-case-search', () => ({ libraryUseCases: mocks.libraryUseCases, rankUseCases: mocks.rankUseCases }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))

const { GET } = await import('./route')

const scope = { workspaceId: 7, organizationId: null, organizationStaff: false, rerunTemplates: true }
const USE_CASES = [{ id: 'sdr:scout:0' }]
const RANKING = [{ id: 'sdr:scout:0', score: 0.5 }]

describe('GET /api/use-case-search', () => {
    beforeEach(() => {
        Object.values(mocks).forEach(mock => mock.mockReset())
        mocks.getAdminEmail.mockResolvedValue(null)
        mocks.sessionLibraryScope.mockResolvedValue(scope)
        mocks.libraryUseCases.mockResolvedValue(USE_CASES)
        mocks.rankUseCases.mockResolvedValue(RANKING)
    })

    it('ranks the use cases of the viewer’s library by meaning', async () => {
        const res = await GET(new Request('http://app/api/use-case-search?q=trouver+des+prospects'))
        expect(await res.json()).toEqual({ available: true, ranking: RANKING })
        expect(mocks.libraryUseCases).toHaveBeenCalledWith({}, scope, ['published'])
        expect(mocks.rankUseCases).toHaveBeenCalledWith(USE_CASES, 'trouver des prospects')
    })

    it('reads the drafts too for an admin', async () => {
        mocks.getAdminEmail.mockResolvedValue('admin@rerun.build')
        await GET(new Request('http://app/api/use-case-search?q=leads'))
        expect(mocks.libraryUseCases).toHaveBeenCalledWith({}, scope, ['published', 'unlisted', 'draft'])
    })

    it('says so for good without an embedding key', async () => {
        mocks.rankUseCases.mockResolvedValue(null)
        const res = await GET(new Request('http://app/api/use-case-search?q=leads'))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ available: false })
    })

    it('answers 500 when the model fails, so only that search falls back to words', async () => {
        vi.spyOn(console, 'error').mockImplementationOnce(() => {})
        mocks.rankUseCases.mockRejectedValue(new Error('429'))
        expect((await GET(new Request('http://app/api/use-case-search?q=leads'))).status).toBe(500)
    })
})
