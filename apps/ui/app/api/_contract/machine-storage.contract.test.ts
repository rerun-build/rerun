import { mobileApi, type MachineStorageAnswer, type StorageRef } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The Storage screen of the app: what fills the disk of the machine, and an admin freeing it.
const state = vi.hoisted(() => ({
    db: null as FakeSupabase | null,
    ctx: null as WorkspaceContext | null,
    answer: null as MachineStorageAnswer | null,
    visible: 'all' as 'all' | Set<string>,
    freed: [] as string[],
}))

vi.mock('@/app/api/_auth/ownership', async importOriginal => {
    const original = await importOriginal<typeof import('@/app/api/_auth/ownership')>()
    return {
        ...original,
        requireWorkspaceContext: async () => state.ctx,
        requireAdminContext: async () => {
            if (state.ctx?.role !== 'admin') throw new original.AuthorizationError('adminOnly')
            return state.ctx
        },
    }
})
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), isStoragePackOffered: () => true }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<object>()), visibleAgentIds: async () => state.visible }))
vi.mock('@/app/api/_services/workspace-engine.service', async importOriginal => ({ ...(await importOriginal<object>()), getWorkspaceConnection: async () => ({ baseUrl: 'http://engine.test', apiKey: 'k' }) }))
vi.mock('@/lib/engine/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/engine/client')>()),
    getMachineStorage: async () => state.answer,
    deleteFile: async (_conn: unknown, base: string, path: string) => void state.freed.push(`${base}?${path}`),
    clearMachineStorage: async (_conn: unknown, clear: { target: string; cache?: string }) => void state.freed.push(`clear:${clear.target}:${clear.cache ?? '*'}`),
}))

const item = (path: string, ref: StorageRef | null) => ({ path, bytes: 2_000_000, modifiedAt: '2026-12-10T09:00:00.000Z', folder: false, action: ref ? ('delete' as const) : null, ref })

const storage = {
    diskBytes: 20e9,
    usedBytes: 17e9,
    measuredAt: '2026-12-11T09:00:00.000Z',
    places: [
        { id: 'coworker:scout', kind: 'coworker' as const, bytes: 5e9, grewBytes: 1e8, coworker: { id: 'scout', name: 'scout' }, parts: [{ part: 'files' as const, bytes: 4e9 }], largest: [item('workspace/leads.csv', { root: 'agent', agentId: 'scout', path: 'leads.csv' })], clearable: false },
        { id: 'coworker:keeper', kind: 'coworker' as const, bytes: 2e9, grewBytes: 0, coworker: { id: 'keeper', name: 'keeper' }, largest: [], clearable: false },
        { id: 'uploads', kind: 'uploads' as const, bytes: 1e9, grewBytes: 0, largest: [item('Inbox Keeper/chat-uploads/a.pdf', { root: 'agent', agentId: 'keeper', path: 'chat-uploads/a.pdf' })], clearable: false },
        { id: 'caches', kind: 'caches' as const, bytes: 3e9, grewBytes: 0, largest: [], clearable: true },
    ],
}

// The first test imports the routes cold.
describe('the Storage screen of the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.db = fakeSupabase(
            tableResolver({
                agents: [
                    { id: 'a-scout', name: 'Sales Scout', kind: 'coworker', engine_agent_id: 'scout', workspace_id: 7 },
                    { id: 'a-keeper', name: 'Inbox Keeper', kind: 'coworker', engine_agent_id: 'keeper', workspace_id: 7 },
                ],
            }),
        )
        state.ctx = contractContext(state.db)
        state.answer = { storage, measuring: false }
        state.visible = 'all'
        state.freed = []
    })

    it('reads what fills the disk with the names and ids the app gives the coworkers', async () => {
        const { GET } = await import('@/app/api/v1/machine/storage/route')
        const view = (await expectContract(mobileApi.getMachineStorage, await callRoute(GET, mobileApi.getMachineStorage))) as { storage: typeof storage; canFree: boolean; addStorage: string }
        expect(view).toMatchObject({ state: 'ready', measuring: false, canFree: true, addStorage: 'yes' })
        expect(view.storage.places.find(place => place.id === 'coworker:scout')?.coworker).toEqual({ id: 'a-scout', name: 'Sales Scout' })
        expect(view.storage.places.find(place => place.id === 'coworker:scout')?.largest[0]?.ref).toEqual({ root: 'agent', agentId: 'scout', path: 'leads.csv' })
    })

    it('says it is still measuring, and that an engine is too old to', async () => {
        const { GET } = await import('@/app/api/v1/machine/storage/route')
        state.answer = { storage: null, measuring: true }
        expect(await expectContract(mobileApi.getMachineStorage, await callRoute(GET, mobileApi.getMachineStorage, { query: { fresh: '1' } }))).toMatchObject({ state: 'ready', storage: null, measuring: true })
        state.answer = null
        expect(await expectContract(mobileApi.getMachineStorage, await callRoute(GET, mobileApi.getMachineStorage))).toMatchObject({ state: 'outdated', storage: null })
    })

    it('hides from a member kept out of a Box the names and files of its coworkers', async () => {
        state.ctx = contractContext(state.db!, { role: 'member' })
        state.visible = new Set(['a-scout'])
        const { GET } = await import('@/app/api/v1/machine/storage/route')
        const view = (await expectContract(mobileApi.getMachineStorage, await callRoute(GET, mobileApi.getMachineStorage))) as { storage: typeof storage; canFree: boolean; addStorage: string }
        expect(view).toMatchObject({ canFree: false, addStorage: 'adminOnly' })
        const ids = view.storage.places.map(place => place.id)
        expect(ids).toContain('coworker:others')
        expect(ids).not.toContain('coworker:keeper')
        expect(view.storage.places.find(place => place.id === 'uploads')?.largest).toEqual([])
    })

    it('lets an admin delete a file and clear the caches, and no one else', async () => {
        const { POST } = await import('@/app/api/v1/machine/storage/free/route')
        const refs: StorageRef[] = [{ root: 'agent', agentId: 'scout', path: 'leads.csv' }, { root: 'shared', path: 'clients/report.zip' }, { root: 'caches' }]
        expect(await expectContract(mobileApi.freeMachineStorage, await callRoute(POST, mobileApi.freeMachineStorage, { body: { refs } }))).toMatchObject({ state: 'ready' })
        expect(state.freed).toEqual(['/agents/scout/files?leads.csv', '/shared/files?clients/report.zip', 'clear:caches:*'])

        state.ctx = contractContext(state.db!, { role: 'member' })
        await expectContract(mobileApi.freeMachineStorage, await callRoute(POST, mobileApi.freeMachineStorage, { body: { refs } }), 403)
        expect(state.freed).toHaveLength(3)
    })
})
