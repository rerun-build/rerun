import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { UNPLACED_COL } from '@/lib/board/iso'

type Rect = { id: string; name: string; col_start: number; row_start: number; col_end: number; row_end: number }

const state = vi.hoisted(() => ({
    forgetSpaceRoutes: vi.fn<(workspaceId: number, spaceId: string) => Promise<void>>(async () => {}),
    spaces: [] as Rect[],
    agents: [] as { id: string; col: number; row: number }[],
    writes: [] as { table: string; id: string; payload: Record<string, number> }[],
    failOn: null as string | null,
    failRead: null as string | null,
    assertPermissionInSpace: vi.fn(async () => ({})),
    assertSpaceAccess: vi.fn(async () => ({})),
    hidden: new Set<string>(),
}))

vi.mock('@/app/api/_auth/access', () => ({
    BOX_NOT_FOUND: 'boxNotFound',
    assertSpaceAccess: state.assertSpaceAccess,
    can: () => true,
    managesEveryBox: () => true,
    spaceAccessMap: async () => new Map(state.spaces.map(space => [space.id, state.hidden.has(space.id) ? 'none' : 'manage'])),
}))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionInSpace: state.assertPermissionInSpace }))
vi.mock('@/app/api/_services/model-routes.service', () => ({ forgetSpaceRoutes: state.forgetSpaceRoutes }))
vi.mock('@/app/api/_services/naming.service', () => ({ ensureWorkspaceNamed: vi.fn(), resolveBoxName: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ ensureWorkspaceEngine: vi.fn() }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectCount: async () => ({ data: 0, error: null }),
    selectMany: async (_client: unknown, table: string) =>
        state.failRead === table ? { data: null, error: { message: 'connection reset' } } : { data: table === 'spaces' ? state.spaces : state.agents, error: null },
}))
vi.mock('@/supabase/serviceRole', () => ({
    createServiceRoleClient: () => ({
        from: (table: string) => ({
            update: (payload: Record<string, number>) => ({
                eq: async (_column: string, id: string) => {
                    state.writes.push({ table, id, payload })
                    return { error: state.failOn === `${table}:${id}` && state.writes.filter(w => w.id === id).length === 1 ? { message: 'connection reset' } : null }
                },
            }),
        }),
    }),
}))

const { moveBox } = await import('./box.service')

const actor: Actor = { kind: 'workspace', workspaceId: 1 }
const box = (id: string, name: string, col: number, row: number): Rect => ({ id, name, col_start: col, row_start: row, col_end: col + 7, row_end: row + 7 })

describe('moving a Box', () => {
    beforeEach(() => {
        state.spaces = [box('admin', 'Administration', 0, 0), box('marketing', 'Marketing', 0, 20)]
        state.agents = [
            { id: 'lea', col: 1, row: 21 },
            { id: 'noah', col: UNPLACED_COL, row: 0 },
        ]
        state.writes = []
        state.failOn = null
        state.failRead = null
        state.hidden = new Set()
        state.assertPermissionInSpace.mockClear()
    })

    it('lays it to the right of another Box and carries its placed coworkers by the same step', async () => {
        const moved = await moveBox(actor, 'marketing', { nextTo: 'admin', side: 'right' })
        expect(moved).toEqual({ ok: true, rect: { colStart: 9, rowStart: -9, colEnd: 16, rowEnd: -2 }, carried: 1 })
        expect(state.writes).toEqual([
            { table: 'spaces', id: 'marketing', payload: { col_start: 9, row_start: -9, col_end: 16, row_end: -2 } },
            { table: 'agents', id: 'lea', payload: { col: 10, row: -8 } },
        ])
        expect(state.assertPermissionInSpace).toHaveBeenCalledWith('marketing', 'boxes.delete', actor)
        expect(state.assertPermissionInSpace).toHaveBeenCalledWith('marketing', 'coworkers.edit', actor)
        expect(state.assertSpaceAccess).toHaveBeenCalledWith('admin', 'use', actor)
    })

    it('keeps its size when it is given a corner', async () => {
        state.spaces[1] = { id: 'marketing', name: 'Marketing', col_start: 0, row_start: 20, col_end: 11, row_end: 25 }
        expect(await moveBox(actor, 'marketing', { col: 30, row: 30 })).toMatchObject({ ok: true, rect: { colStart: 30, rowStart: 30, colEnd: 41, rowEnd: 35 } })
    })

    it('names the Box in the way and writes nothing', async () => {
        state.spaces.push(box('sales', 'Sales', 12, -12))
        expect(await moveBox(actor, 'marketing', { nextTo: 'admin', side: 'right' })).toEqual({ ok: false, blockedBy: { id: 'sales', name: 'Sales' } })
        expect(state.writes).toEqual([])
    })

    it('refuses without naming a Box in the way the actor cannot see', async () => {
        state.spaces.push(box('board', 'Board room', 12, -12))
        state.hidden = new Set(['board'])
        expect(await moveBox(actor, 'marketing', { nextTo: 'admin', side: 'right' })).toEqual({ ok: false, blockedBy: null })
        expect(state.writes).toEqual([])
    })

    it('does not ask about its coworkers when it holds none on the board', async () => {
        state.agents = [{ id: 'noah', col: UNPLACED_COL, row: 0 }]
        await moveBox(actor, 'marketing', { nextTo: 'admin', side: 'below' })
        expect(state.assertPermissionInSpace).not.toHaveBeenCalledWith('marketing', 'coworkers.edit', actor)
    })

    it('touches nothing when the role cannot manage the Box', async () => {
        state.assertPermissionInSpace.mockRejectedValueOnce(new Error('missingPermission'))
        await expect(moveBox(actor, 'marketing', { nextTo: 'admin', side: 'right' })).rejects.toThrow('missingPermission')
        expect(state.writes).toEqual([])
    })

    it('refuses a Box beside itself or beside one of another workspace', async () => {
        await expect(moveBox(actor, 'marketing', { nextTo: 'marketing', side: 'right' })).rejects.toMatchObject({ code: 'boxNotFound' })
        await expect(moveBox(actor, 'marketing', { nextTo: 'elsewhere', side: 'right' })).rejects.toMatchObject({ code: 'boxNotFound' })
        expect(state.writes).toEqual([])
    })

    it('moves nothing when its coworkers cannot be read', async () => {
        state.failRead = 'agents'
        await expect(moveBox(actor, 'marketing', { nextTo: 'admin', side: 'right' })).rejects.toMatchObject({ code: 'moveBoxFailedBecause' })
        expect(state.writes).toEqual([])
    })

    it('writes every old place back when one write fails', async () => {
        state.failOn = 'agents:lea'
        await expect(moveBox(actor, 'marketing', { nextTo: 'admin', side: 'right' })).rejects.toMatchObject({ code: 'moveBoxFailedBecause' })
        expect(state.writes.slice(2)).toEqual([
            { table: 'spaces', id: 'marketing', payload: { col_start: 0, row_start: 20, col_end: 7, row_end: 27 } },
            { table: 'agents', id: 'lea', payload: { col: 1, row: 21 } },
        ])
    })
})
