import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'

const state = vi.hoisted(() => ({
    forgetSpaceRoutes: vi.fn<(workspaceId: number, spaceId: string) => Promise<void>>(async () => {}),
    agentCounts: [] as number[],
    boundaries: [] as string[],
    detachError: null as { message: string } | null,
    spacesError: null as { message: string } | null,
    calls: [] as string[],
    assertPermissionInSpace: vi.fn(async () => ({})),
    can: vi.fn<(actor: unknown, key: string) => boolean>(() => true),
}))

vi.mock('@/app/api/_auth/access', () => ({ BOX_NOT_FOUND: 'boxNotFound', assertSpaceAccess: async () => ({}), can: state.can }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionInSpace: state.assertPermissionInSpace }))
vi.mock('@/app/api/_services/model-routes.service', () => ({ forgetSpaceRoutes: state.forgetSpaceRoutes }))
vi.mock('@/app/api/_services/naming.service', () => ({ ensureWorkspaceNamed: vi.fn(), resolveBoxName: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ ensureWorkspaceEngine: vi.fn() }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectCount: async () => ({ data: state.agentCounts.shift() ?? 0, error: null }),
    selectMany: async (_client: unknown, table: string) => {
        if (table === 'spaces' && state.spacesError) return { data: null, error: state.spacesError }
        const boundary = state.boundaries.shift()
        return { data: boundary ? [{ created_at: boundary }] : [], error: null }
    },
}))

function detached(call: string) {
    state.calls.push(call)
    return { error: state.detachError }
}

vi.mock('@/supabase/serviceRole', () => ({
    createServiceRoleClient: () => ({
        from: (table: string) => ({
            insert: () => {
                state.calls.push(`insert ${table}`)
                return { select: () => ({ single: async () => ({ data: { id: 'new-box' }, error: null }) }) }
            },
            update: () => ({
                eq: () => ({
                    lte: async (_column: string, until: string) => detached(`detach until ${until}`),
                    then: (resolve: (value: { error: { message: string } | null }) => void) => resolve(detached('detach rest')),
                }),
            }),
            delete: () => ({
                eq: async () => {
                    state.calls.push(`delete ${table}`)
                    return { error: null }
                },
            }),
        }),
    }),
}))

const { createBox, deleteBox } = await import('./box.service')
const { ensureWorkspaceEngine } = await import('@/app/api/_services/workspace-engine.service')

const actor: Actor = { kind: 'workspace', workspaceId: 1 }

describe('creating a Box', () => {
    it('refuses a role without boxes.create before it claims anything', async () => {
        state.can.mockImplementationOnce((_actor, key) => key !== 'boxes.create')
        const viewer: Actor = { kind: 'user', userId: 'viewer', workspaceId: 1, role: 'member', boxScope: 'all' }
        expect(await createBox({ workspaceId: 1, userId: 'viewer', actor: viewer })).toMatchObject({ ok: false, code: 'missingPermission' })
        expect(state.can).toHaveBeenCalledWith(viewer, 'boxes.create')
        expect(ensureWorkspaceEngine).not.toHaveBeenCalled()
    })

    it('creates nothing when the Boxes it would sit among cannot be read (RER-1462)', async () => {
        vi.mocked(ensureWorkspaceEngine).mockResolvedValueOnce({ ok: true } as never)
        state.calls = []
        state.spacesError = { message: 'connection reset' }
        try {
            expect(await createBox({ workspaceId: 1, userId: 'owner', actor })).toMatchObject({ ok: false, code: 'boxCreateFailed' })
            expect(state.calls).toEqual([])
        } finally {
            state.spacesError = null
        }
    })
})

describe('deleting a Box', () => {
    beforeEach(() => {
        state.agentCounts = []
        state.boundaries = []
        state.detachError = null
        state.calls = []
    })

    it('detaches its notifications by batches before deleting it, so the delete has nothing left to rewrite', async () => {
        state.boundaries = ['t1', 't2']
        await deleteBox(actor, 'box')
        expect(state.calls).toEqual(['detach until t1', 'detach until t2', 'detach rest', 'delete spaces'])
    })

    it('asks boxes.delete in the Box, and touches nothing when the role lacks it', async () => {
        await deleteBox(actor, 'box')
        expect(state.assertPermissionInSpace).toHaveBeenCalledWith('box', 'boxes.delete', actor)
        state.calls = []
        state.assertPermissionInSpace.mockRejectedValueOnce(new Error('missingPermission'))
        await expect(deleteBox(actor, 'box')).rejects.toThrow('missingPermission')
        expect(state.calls).toEqual([])
    })

    it('keeps the Box when its notifications cannot be detached', async () => {
        state.detachError = { message: 'canceling statement due to statement timeout' }
        await expect(deleteBox(actor, 'box')).rejects.toMatchObject({ code: 'deleteBoxFailedBecause' })
        expect(state.calls).not.toContain('delete spaces')
    })

    it('takes its Smart routing routes with it, whoever deletes it, and only once it is gone', async () => {
        state.forgetSpaceRoutes.mockClear()
        await deleteBox(actor, 'box')
        expect(state.forgetSpaceRoutes).toHaveBeenCalledWith(1, 'box')
        state.forgetSpaceRoutes.mockClear()
        state.detachError = { message: 'timeout' }
        await expect(deleteBox(actor, 'box')).rejects.toMatchObject({ code: 'deleteBoxFailedBecause' })
        expect(state.forgetSpaceRoutes).not.toHaveBeenCalled()
    })

    it('touches nothing while the Box still holds coworkers', async () => {
        state.agentCounts = [2]
        await expect(deleteBox(actor, 'box')).rejects.toMatchObject({ code: 'boxStillHoldsCoworkers' })
        expect(state.calls).toEqual([])
    })

    it('keeps the Box when a coworker moved into it while its notifications were being detached', async () => {
        state.agentCounts = [0, 1]
        state.boundaries = ['t1']
        await expect(deleteBox(actor, 'box')).rejects.toMatchObject({ code: 'boxStillHoldsCoworkers' })
        expect(state.calls).toEqual(['detach until t1', 'detach rest'])
    })
})
