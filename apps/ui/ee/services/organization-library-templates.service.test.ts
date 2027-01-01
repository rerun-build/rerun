import { beforeEach, describe, expect, it, vi } from 'vitest'

import { HAVRE, NORDLYS, organizationContext, organizationWorld, type OrganizationWorld } from '@/ee/test/organization-world'

const mocks = vi.hoisted(() => ({ copy: vi.fn(), remove: vi.fn(), client: vi.fn() }))
vi.mock('@/lib/storage/private', () => ({ copyPrivateFile: mocks.copy, removePrivateFiles: mocks.remove }))
vi.mock('@/lib/templates/write', () => ({ uniqueTemplateSlug: async (_client: unknown, base: string) => base }))
vi.mock('@/lib/templates/capture', () => ({ captureAgents: vi.fn(), planCapture: vi.fn() }))
vi.mock('@/lib/templates/install', () => ({ installTemplate: vi.fn() }))
vi.mock('@/lib/templates/install-guard', () => ({ assertTemplateInstallable: vi.fn() }))
vi.mock('./organization-staff.service', () => ({ joinOrganizationWorkspaceAsStaff: vi.fn() }))
vi.mock('@/ee/lib/organization-api/workspace-tools', () => ({ runAccountTool: vi.fn(), staffActor: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: mocks.client }))

const { addLibraryTemplate, listLibraryTemplates } = await import('./organization-library-templates.service')

const SALES = '00000000-0000-4000-8000-00000000c001'
const DRAFT = '00000000-0000-4000-8000-00000000c002'
const THEIRS = '00000000-0000-4000-8000-00000000c003'

const archive = (agentKey: string) => ({ agentKey, engineAgentId: `e-${agentKey}`, path: `sales/${agentKey}/original.tar.gz`, bytes: 10, capturedAt: '2026-12-01T00:00:00.000Z' })

function libraryRow(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        slug: `sales-${id.slice(-4)}`,
        title: 'Sales team for Rerun',
        tagline: 'Rerun answers every lead',
        long_description: 'Ask Rerun for a report.',
        category: 'sales',
        tags: ['leads'],
        connectors: [],
        setup_minutes: 5,
        agents: [
            { key: 'ada', name: 'Ada', role: 'Writes the Rerun reports' },
            { key: 'bob', name: 'Bob', role: 'Follows up' },
        ],
        agent_archives: [archive('ada'), archive('bob')],
        agent_count: 2,
        gallery: [],
        featured: false,
        status: 'published',
        show_in_library: true,
        organization_id: null,
        origin_template_id: null,
        published_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
        ...overrides,
    }
}

let world: OrganizationWorld
let ctx: ReturnType<typeof organizationContext>

const ours = () => world.rows('templates').filter(row => row.organization_id === NORDLYS)

beforeEach(() => {
    vi.clearAllMocks()
    world = organizationWorld({ templates: [libraryRow(SALES), libraryRow(DRAFT, { status: 'draft' }), libraryRow(THEIRS, { organization_id: HAVRE })] })
    ctx = organizationContext(world)
    mocks.client.mockReturnValue(world.client)
    mocks.copy.mockResolvedValue(undefined)
    mocks.remove.mockResolvedValue(undefined)
})

describe('addLibraryTemplate', () => {
    it('makes a template of the organization, kept to its team, with files of its own', async () => {
        const added = await addLibraryTemplate(ctx, SALES)
        expect(added).toMatchObject({ originTemplateId: SALES, reach: { kind: 'internal' }, installedIn: [] })

        const [copy] = ours()
        expect(copy).toMatchObject({ origin_template_id: SALES, status: 'published', show_in_library: false, show_in_marketplace: false })
        const paths = (copy.agent_archives as { path: string }[]).map(({ path }) => path)
        expect(paths).toHaveLength(2)
        expect(new Set([...paths, 'sales/ada/original.tar.gz', 'sales/bob/original.tar.gz']).size).toBe(4)
        expect(mocks.copy.mock.calls.map(([, , from, to]) => [from, to])).toEqual([
            ['sales/ada/original.tar.gz', paths[0]],
            ['sales/bob/original.tar.gz', paths[1]],
        ])
    })

    it('says it under the name of the organization', async () => {
        const added = await addLibraryTemplate(ctx, SALES)
        expect(added).toMatchObject({ name: 'Sales team for Nordlys', description: 'Nordlys answers every lead' })
        expect(added.coworkers[0].role).toBe('Writes the Nordlys reports')
        expect(ours()[0].long_description).toBe('Ask Nordlys for a report.')
    })

    it('refuses the same one twice, without copying a file', async () => {
        await addLibraryTemplate(ctx, SALES)
        mocks.copy.mockClear()
        await expect(addLibraryTemplate(ctx, SALES)).rejects.toMatchObject({ code: 'templateAlreadyAdded' })
        expect(mocks.copy).not.toHaveBeenCalled()
        expect(ours()).toHaveLength(1)
    })

    it('keeps one of two clicks, and removes the files of the other', async () => {
        const results = await Promise.allSettled([addLibraryTemplate(ctx, SALES), addLibraryTemplate(ctx, SALES)])
        expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
        expect(results.find(result => result.status === 'rejected')?.reason).toMatchObject({ code: 'templateAlreadyAdded' })
        expect(ours()).toHaveLength(1)
        const kept = (ours()[0].agent_archives as { path: string }[]).map(({ path }) => path)
        const removed = mocks.remove.mock.calls.flatMap(([, , paths]) => paths as string[])
        expect(removed).toHaveLength(2)
        expect(removed.some(path => kept.includes(path))).toBe(false)
    })

    it('leaves nothing behind when a file does not copy', async () => {
        mocks.copy.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('storage down'))
        await expect(addLibraryTemplate(ctx, SALES)).rejects.toThrow('storage down')
        expect(ours()).toHaveLength(0)
        expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.any(String), [mocks.copy.mock.calls[0][3]])
    })

    it('refuses a draft, and a template of another organization', async () => {
        for (const id of [DRAFT, THEIRS]) await expect(addLibraryTemplate(ctx, id)).rejects.toMatchObject({ code: 'templateNotFoundDot' })
        expect(mocks.copy).not.toHaveBeenCalled()
    })
})

describe('listLibraryTemplates', () => {
    it('lists what Rerun publishes under the name of the organization, with the copy it already made', async () => {
        const before = await listLibraryTemplates(ctx)
        expect(before.map(({ id, name, templateId }) => ({ id, name, templateId }))).toEqual([{ id: SALES, name: 'Sales team for Nordlys', templateId: null }])
        const added = await addLibraryTemplate(ctx, SALES)
        expect((await listLibraryTemplates(ctx))[0].templateId).toBe(added.id)
    })
})
