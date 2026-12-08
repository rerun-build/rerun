import { selectMany, selectSingle } from '@/supabase/supabase-helpers'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readSpaceAccess, workspaceActor, type Actor } from '@/app/api/_auth/access'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import { landingCell, moveAgentToBox, takeFreeCellInSpace } from './agent.service'

vi.mock('@/lib/engine/client', () => ({
    createAgent: vi.fn(),
    deleteAgent: vi.fn(),
    duplicateAgent: vi.fn(),
    importAgentArchive: vi.fn(),
    listSchedules: vi.fn(),
    patchAgent: vi.fn(),
    updateSchedule: vi.fn(),
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: vi.fn(), selectSingle: vi.fn() }))
vi.mock('@/lib/copy-name', () => ({ duplicateAgentName: vi.fn() }))
vi.mock('./capacity.service', () => ({ PLAN_LIMIT_REASON: 'plan_limit', hasFreeAgentSlot: vi.fn() }))
vi.mock('./space.service', () => ({ getSpaceConnection: vi.fn() }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ syncCoworkerBoxes: vi.fn() }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), readSpaceAccess: vi.fn() }))

const admin = workspaceActor(1)
const member: Actor = { kind: 'user', userId: 'u2', workspaceId: 1, role: 'member', boxScope: 'all' }

// Every anchor of an 8×8 Box at the origin taken by a 2×2 coworker.
const FULL = Array.from({ length: 16 }, (_, i) => ({ col: (i % 4) * 2, row: Math.floor(i / 4) * 2 }))
const BOX = { workspace_id: 1, col_start: 0, row_start: 0, col_end: 7, row_end: 7 }
const box = (colStart: number, rowStart: number) => ({ col_start: colStart, row_start: rowStart, col_end: colStart + 7, row_end: rowStart + 7 })

// A client whose conditional write of the Box's bounds touches the rows of `written`, one answer per call.
function growthClient(...written: { id: string }[][]) {
    const answers = [...written]
    const filters: unknown[][] = []
    const chain = {
        eq: (...filter: unknown[]) => {
            filters.push(filter)
            return chain
        },
        select: async () => ({ data: answers.shift() ?? [], error: null }),
    }
    const update = vi.fn(() => chain)
    return { client: { from: () => ({ update }) } as never, update, filters }
}

function readBoard(spaces: (typeof BOX)[], occupants: { col: number; row: number }[][], neighbours: ReturnType<typeof box>[] = []) {
    const spaceReads = [...spaces]
    const occupantReads = [...occupants]
    vi.mocked(selectSingle).mockImplementation((async () => ({ data: spaceReads.length > 1 ? spaceReads.shift() : spaceReads[0] })) as never)
    vi.mocked(selectMany).mockImplementation((async (_client: unknown, table: string) =>
        table === 'spaces' ? { data: neighbours } : { data: occupantReads.length > 1 ? occupantReads.shift() : occupantReads[0] }) as never)
}

describe('takeFreeCellInSpace', () => {
    beforeEach(() => vi.clearAllMocks())

    it('uses the first corner when it is free', async () => {
        readBoard([BOX], [[]])
        await expect(takeFreeCellInSpace({} as never, 'space')).resolves.toEqual({ col: 0, row: 0 })
    })

    it('continues the historical row-major scan after occupied cells', async () => {
        readBoard([BOX], [[{ col: 0, row: 0 }]])
        await expect(takeFreeCellInSpace({} as never, 'space')).resolves.toEqual({ col: 2, row: 0 })
    })

    it('grows a full Box by one coworker strip and seats the newcomer in it', async () => {
        readBoard([BOX], [FULL])
        const db = growthClient([{ id: 'space' }])

        await expect(takeFreeCellInSpace(db.client, 'space')).resolves.toEqual({ col: 8, row: 0 })
        expect(db.update).toHaveBeenCalledWith({ col_start: 0, row_start: 0, col_end: 9, row_end: 7 })
        // Written only over the bounds it was read with.
        expect(db.filters).toEqual([
            ['id', 'space'],
            ['col_start', 0],
            ['row_start', 0],
            ['col_end', 7],
            ['row_end', 7],
        ])
    })

    it('leaves the coworker without a cell when every face of the Box is blocked', async () => {
        readBoard([BOX], [FULL], [box(9, 0), box(-9, 0), box(0, 9), box(0, -9)])
        const db = growthClient()

        await expect(takeFreeCellInSpace(db.client, 'space')).resolves.toBeNull()
        expect(db.update).not.toHaveBeenCalled()
    })

    it('does not grow the Box when the Boxes around it cannot be read', async () => {
        readBoard([BOX], [FULL])
        vi.mocked(selectMany).mockImplementation((async (_client: unknown, table: string) =>
            table === 'spaces' ? { data: null, error: { message: 'timeout' } } : { data: FULL }) as never)
        const db = growthClient([{ id: 'space' }])

        await expect(takeFreeCellInSpace(db.client, 'space')).rejects.toThrow('timeout')
        expect(db.update).not.toHaveBeenCalled()
    })

    it('reads the Box again when another arrival grew it first, and takes the room that one left', async () => {
        const grown = { ...BOX, col_end: 9 }
        readBoard([BOX, grown], [FULL, [...FULL, { col: 8, row: 0 }]])
        const db = growthClient([])

        await expect(takeFreeCellInSpace(db.client, 'space')).resolves.toEqual({ col: 8, row: 2 })
        expect(db.update).toHaveBeenCalledTimes(1)
    })
})

describe('landingCell', () => {
    beforeEach(() => vi.clearAllMocks())

    it('keeps the cell the user picked, without reading the Box', async () => {
        await expect(landingCell({} as never, 'space', { col: 4, row: 2 })).resolves.toEqual({ col: 4, row: 2 })
        expect(selectSingle).not.toHaveBeenCalled()
    })

    it('leaves the coworker unplaced when its full Box cannot be grown right now, instead of failing a creation the engine already holds', async () => {
        readBoard([BOX], [FULL])
        vi.mocked(selectMany).mockImplementation((async (_client: unknown, table: string) =>
            table === 'spaces' ? { data: null, error: { message: 'timeout' } } : { data: FULL }) as never)
        const db = growthClient([{ id: 'space' }])

        await expect(landingCell(db.client, 'space', undefined)).resolves.toBeNull()
        expect(db.update).not.toHaveBeenCalled()
    })
})

describe('moveAgentToBox', () => {
    const update = vi.fn()
    const eq = vi.fn()

    beforeEach(() => {
        vi.clearAllMocks()
        eq.mockResolvedValue({ error: null })
        update.mockReturnValue({ eq })
        vi.mocked(createServiceRoleClient).mockReturnValue({ from: () => ({ update }) } as never)
        vi.mocked(selectSingle).mockImplementation(((_client: unknown, table: string) =>
            Promise.resolve(table === 'agents' ? { data: { space_id: 'from', workspace_id: 1 } } : { data: { col_start: 10, row_start: 0, col_end: 17, row_end: 7 } })) as never)
        vi.mocked(selectMany).mockResolvedValue({ data: [] } as never)
        vi.mocked(readSpaceAccess).mockResolvedValue('manage')
    })

    it('moves the anchor along with the Box, so the tile is drawn where it now belongs', async () => {
        await expect(moveAgentToBox('agent', 'to', admin)).resolves.toEqual({ ok: true, position: { col: 10, row: 0 } })
        expect(update).toHaveBeenCalledWith({ space_id: 'to', col: 10, row: 0, sidebar_order: null })
    })

    it('places it in the new Box of the Simple view where it was dropped', async () => {
        await moveAgentToBox('agent', 'to', admin, 2.5)
        expect(update).toHaveBeenCalledWith({ space_id: 'to', col: 10, row: 0, sidebar_order: 2.5 })
    })

    it('refuses a full Box that cannot grow rather than leaving the agent unplaced', async () => {
        const occupants = [{ col: 10, row: 0 }, { col: 12, row: 0 }, { col: 14, row: 0 }, { col: 16, row: 0 }]
        const neighbours = [box(19, -3), box(1, -3), box(10, 3), box(10, -10)]
        vi.mocked(selectMany).mockImplementation((async (_client: unknown, table: string) => ({ data: table === 'spaces' ? neighbours : occupants })) as never)
        vi.mocked(selectSingle).mockImplementation(((_client: unknown, table: string) =>
            Promise.resolve(table === 'agents' ? { data: { space_id: 'from', workspace_id: 1 } } : { data: { workspace_id: 1, col_start: 10, row_start: 0, col_end: 17, row_end: 1 } })) as never)

        await expect(moveAgentToBox('agent', 'to', admin)).resolves.toEqual({ ok: false, error: 'That Box has no room left. Free a cell in it first.', code: 'boxFull' })
        expect(update).not.toHaveBeenCalled()
    })

    it('refuses the Box the agent is already in', async () => {
        await expect(moveAgentToBox('agent', 'from', admin)).resolves.toEqual({ ok: false, error: 'This coworker is already in that Box', code: 'coworkerAlreadyInBox' })
        expect(update).not.toHaveBeenCalled()
    })

    it('refuses a member who does not manage both Boxes, before touching the row', async () => {
        vi.mocked(readSpaceAccess).mockImplementation(async (_actor, spaceId) => (spaceId === 'from' ? 'manage' : 'use'))
        await expect(moveAgentToBox('agent', 'to', member)).resolves.toEqual({ ok: false, error: 'Only an admin or a manager of this Box can do this', code: 'boxManagerOnly' })

        vi.mocked(readSpaceAccess).mockImplementation(async (_actor, spaceId) => (spaceId === 'from' ? 'manage' : 'none'))
        await expect(moveAgentToBox('agent', 'to', member)).resolves.toEqual({ ok: false, error: 'Box not found', code: 'boxNotFound' })
        expect(update).not.toHaveBeenCalled()
    })

    it('refuses a coworker of another workspace', async () => {
        await expect(moveAgentToBox('agent', 'to', workspaceActor(2))).resolves.toEqual({ ok: false, error: 'Coworker not found', code: 'coworkerNotFound' })
        expect(update).not.toHaveBeenCalled()
    })
})
