import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { LibraryRow } from '@/lib/templates/library'
import { AppError } from '@/lib/i18n/action-error'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The phone's template library: the list the web shows this workspace, and an install in a Box. The
// library's reads and the install itself are the web's, tested where they live; here, what the app reads.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, installable: true }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))

const row: LibraryRow = {
    id: 'template-1',
    slug: 'lead-finder',
    title: 'Lead finder',
    tagline: 'Finds and qualifies leads',
    long_description: null,
    category: 'sales',
    tags: null,
    gallery: [],
    setup_minutes: 5,
    featured: true,
    status: 'published',
    agent_count: 1,
    agents: [{ key: 'scout', name: 'Scout', role: 'Finds leads', description: 'Finds leads' }],
    connectors: [],
    agent_archives: [{ agentKey: 'scout', path: 'lead-finder/scout/archive.tar.gz', bytes: 2048, capturedAt: '2026-11-01T00:00:00.000Z' }],
    published_at: '2026-11-01T00:00:00.000Z',
    card_image_dark_url: null,
    card_image_light_url: 'https://cdn.rerun.build/templates/lead-finder-light.png',
}

vi.mock('@/lib/templates/library-scope', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/templates/library-scope')>()),
    libraryScopeOf: async () => ({ workspaceId: 7, organizationId: null, organizationStaff: false, rerunTemplates: true }),
    libraryRowsInScope: async () => [row],
}))
vi.mock('@/lib/templates/install-guard', () => ({
    assertTemplateInstallable: async () => {
        if (!state.installable) throw new AppError('noActivePlan')
    },
}))
vi.mock('@/lib/templates/install', () => ({
    installTemplate: async () => ({ imported: 1, inactive: 0, agentIds: ['agent-scout'], failed: [], warnings: [], alreadyInstalled: false }),
}))

const tables = {
    spaces: [{ id: '5b0a1d2e-3c4f-4a5b-8c6d-7e8f9a0b1c2d', workspace_id: 7, name: 'Sales', created_at: '2026-11-02T09:00:00.000Z', visibility: 'workspace' }],
    space_members: [],
    workspace_members: [{ user_id: 'user-ada', workspace_id: 7, role: 'admin', box_scope: 'all', organization_staff: false }],
    workspaces: [{ id: 7, name: 'Atelier Nord', plan: 'pro', subscription_status: 'active', organization_id: null }],
}
const SALES = tables.spaces[0].id

describe('the template library of the mobile app', () => {
    beforeEach(() => {
        state.db = fakeSupabase(tableResolver(tables))
        state.ctx = contractContext(state.db)
        state.installable = true
    })

    it('lists the templates the web shows this workspace, with the coworkers each one installs', async () => {
        const { GET } = await import('@/app/api/v1/templates/route')
        expect(await expectContract(mobileApi.listTemplates, await callRoute(GET, mobileApi.listTemplates))).toEqual([
            { slug: 'lead-finder', title: 'Lead finder', tagline: 'Finds and qualifies leads', category: 'sales', featured: true, agentNames: ['Scout'], cardImageLightUrl: 'https://cdn.rerun.build/templates/lead-finder-light.png', cardImageDarkUrl: null },
        ])
    })

    it('installs a template in a Box and says what it created', async () => {
        const { POST } = await import('@/app/api/v1/templates/[slug]/install/route')
        const outcome = await expectContract(mobileApi.installTemplate, await callRoute(POST, mobileApi.installTemplate, { params: { slug: 'lead-finder' }, body: { spaceId: SALES } }))
        expect(outcome).toMatchObject({ imported: 1, agentIds: ['agent-scout'], alreadyInstalled: false })
    })

    it('refuses an install without a plan, with a code the app tells apart', async () => {
        state.installable = false
        const { POST } = await import('@/app/api/v1/templates/[slug]/install/route')
        expect(await expectContract(mobileApi.installTemplate, await callRoute(POST, mobileApi.installTemplate, { params: { slug: 'lead-finder' }, body: { spaceId: SALES } }), 422)).toMatchObject({ code: 'noActivePlan' })
    })
})
