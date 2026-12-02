import { selectMany, selectSingle } from '@/supabase/supabase-helpers'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readSpaceAccess, workspaceActor, type Actor } from '@/app/api/_auth/access'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import { findFreeCellInSpace, moveAgentOnBoard, moveAgentToBox, readBoardOf } from './agent.service'

vi.mock('@/lib/engine/client', () => ({
    createAgent: vi.fn(),
    deleteAgent: vi.fn(),
    duplicateAgent: vi.fn(),
    importAgentArchive: vi.fn(),
    listSchedules: vi.fn(),
    patchAgent: vi.fn(),
    updateSchedule: vi.fn(),
}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: vi.fn(), selectSingle: vi.fn() }))
vi.mock('@/lib/copy-name', () => ({ duplicateAgentName: vi.fn() }))
vi.mock('./capacity.service', () => ({ PLAN_LIMIT_REASON: 'plan_limit', hasFreeAgentSlot: vi.fn() }))
vi.mock('./space.service', () => ({ getSpaceConnection: vi.fn() }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ syncCoworkerBoxes: vi.fn() }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), readSpaceAccess: vi.fn() }))

const admin = workspaceActor(1)
const member: Actor = { kind: 'user', userId: 'u2', workspaceId: 1, role: 'member', boxScope: 'all' }

describe('findFreeCellInSpace', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(selectSingle).mockResolvedValue({ data: { col_start: 0, row_start: 0, col_end: 7, row_end: 7 } } as never)
    })

    it('uses the first corner when it is free', async () => {
        vi.mocked(selectMany).mockResolvedValue({ data: [] } as never)

        await expect(findFreeCellInSpace({} as never, 'space')).resolves.toEqual({ col: 0, row: 0 })
    })

    it('continues the historical row-major scan after occupied cells', async () => {
        vi.mocked(selectMany).mockResolvedValue({ data: [{ col: 0, row: 0 }] } as never)

        await expect(findFreeCellInSpace({} as never, 'space')).resolves.toEqual({ col: 2, row: 0 })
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

    it('refuses a full Box rather than leaving the agent unplaced', async () => {
        vi.mocked(selectMany).mockResolvedValue({ data: [{ col: 10, row: 0 }, { col: 12, row: 0 }, { col: 14, row: 0 }, { col: 16, row: 0 }] } as never)
        vi.mocked(selectSingle).mockImplementation(((_client: unknown, table: string) =>
            Promise.resolve(table === 'agents' ? { data: { space_id: 'from', workspace_id: 1 } } : { data: { col_start: 10, row_start: 0, col_end: 17, row_end: 1 } })) as never)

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

describe('a coworker moving itself on the board', () => {
    const update = vi.fn()
    const eq = vi.fn()
    const sales = { name: 'Sales', visibility: 'workspace', col_start: 0, row_start: 0, col_end: 7, row_end: 7 }
    const boxes = [
        { id: 'here', name: 'Sales', visibility: 'workspace' },
        { id: 'kahaani', name: 'Kahaani AI', visibility: 'workspace' },
        { id: 'secret', name: 'Board', visibility: 'restricted' },
    ]
    const sam = { id: 'sam', name: 'Sam', col: 4, row: 4 }

    beforeEach(() => {
        vi.clearAllMocks()
        eq.mockResolvedValue({ error: null })
        update.mockReturnValue({ eq })
        vi.mocked(createServiceRoleClient).mockReturnValue({ from: () => ({ update }) } as never)
        vi.mocked(selectSingle).mockImplementation(((_client: unknown, table: string) =>
            Promise.resolve(table === 'agents' ? { data: { space_id: 'here', workspace_id: 1, col: 0, row: 0 } } : { data: sales })) as never)
        vi.mocked(selectMany).mockImplementation(((_client: unknown, table: string) => Promise.resolve({ data: table === 'spaces' ? boxes : [sam] })) as never)
        vi.mocked(readSpaceAccess).mockResolvedValue('manage')
    })

    it('shows its cell, the cells it can stand on, who stands where and the other Boxes', async () => {
        await expect(readBoardOf('me', 1)).resolves.toEqual({
            box: 'Sales',
            you: { col: 0, row: 0 },
            cols: { min: 0, max: 6 },
            rows: { min: 0, max: 6 },
            tileSpan: 2,
            others: [{ name: 'Sam', col: 4, row: 4 }],
            otherBoxes: ['Kahaani AI', 'Board'],
        })
    })

    it('moves to a free cell of its own Box', async () => {
        await expect(moveAgentOnBoard('me', 1, { col: 6, row: 0 })).resolves.toEqual({ box: 'Sales', position: { col: 6, row: 0 } })
        expect(update).toHaveBeenCalledWith({ col: 6, row: 0 })
    })

    it('refuses a cell outside its Box, and says where it can stand', async () => {
        await expect(moveAgentOnBoard('me', 1, { col: 7, row: 0 })).rejects.toThrow('col 0 to 6, row 0 to 6')
        await expect(moveAgentOnBoard('me', 1, { col: -1, row: 0 })).rejects.toThrow('outside your Box')
        expect(update).not.toHaveBeenCalled()
    })

    it('refuses a cell another coworker is standing on, and names it', async () => {
        await expect(moveAgentOnBoard('me', 1, { col: 5, row: 4 })).rejects.toThrow('Sam is already standing there.')
        expect(update).not.toHaveBeenCalled()
    })

    it('asks for a whole col and row, or a Box', async () => {
        await expect(moveAgentOnBoard('me', 1, { col: 1 })).rejects.toThrow('Give a whole col and row')
        await expect(moveAgentOnBoard('me', 1, { col: 1.5, row: 0 })).rejects.toThrow('Give a whole col and row')
    })

    it('sits in another Box by name, in the first free spot, whatever the case', async () => {
        vi.mocked(selectSingle).mockImplementation(((_client: unknown, table: string) =>
            Promise.resolve(table === 'agents' ? { data: { space_id: 'here', workspace_id: 1 } } : { data: { ...sales, col_start: 10, col_end: 17 } })) as never)
        vi.mocked(selectMany).mockImplementation(((_client: unknown, table: string) => Promise.resolve({ data: table === 'spaces' ? boxes : [] })) as never)

        await expect(moveAgentOnBoard('me', 1, { box: ' kahaani ai ' })).resolves.toEqual({ box: 'Kahaani AI', position: { col: 10, row: 0 } })
        expect(update).toHaveBeenCalledWith({ space_id: 'kahaani', col: 10, row: 0, sidebar_order: null })
    })

    it('names the Boxes that exist when the one asked for does not', async () => {
        await expect(moveAgentOnBoard('me', 1, { box: 'Marketing' })).rejects.toThrow('No Box is called "Marketing". The Boxes are: Sales, Kahaani AI, Board.')
        expect(update).not.toHaveBeenCalled()
    })

    it('stays out of a Box open to other people than its own', async () => {
        await expect(moveAgentOnBoard('me', 1, { box: 'Board' })).rejects.toThrow('open to the same people')
        expect(update).not.toHaveBeenCalled()
    })

    it('refuses a coworker of another workspace', async () => {
        await expect(readBoardOf('me', 2)).rejects.toThrow('Coworker not found.')
        await expect(moveAgentOnBoard('me', 2, { col: 2, row: 2 })).rejects.toThrow('Coworker not found.')
        expect(update).not.toHaveBeenCalled()
    })
})
