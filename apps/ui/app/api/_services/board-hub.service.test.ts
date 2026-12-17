import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    selectMaybeSingle: vi.fn(),
    selectMany: vi.fn(),
    selectAll: vi.fn(),
    moveAgentToBox: vi.fn(),
    update: vi.fn(),
    eq: vi.fn(),
}))

vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: mocks.selectMaybeSingle, selectMany: mocks.selectMany, selectAll: mocks.selectAll }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({ from: () => ({ update: mocks.update }) }) }))
vi.mock('./agent.service', () => ({ moveAgentToBox: mocks.moveAgentToBox }))

const { dispatchBoardHubTool, isBoardHubTool } = await import('./board-hub.service')

const SALES = { id: 'sales', name: 'Sales', visibility: 'workspace', col_start: 0, row_start: 0, col_end: 7, row_end: 7 }
const MARKETING = { id: 'marketing', name: 'Marketing', visibility: 'workspace', col_start: 10, row_start: 0, col_end: 17, row_end: 7 }
const LEGAL = { id: 'legal', name: 'Legal', visibility: 'restricted', col_start: 0, row_start: 10, col_end: 7, row_end: 17 }
const BOXES = [SALES, MARKETING, LEGAL]
const SAM = { id: 'sam', name: 'Sam', col: 4, row: 4 }

let me: Record<string, unknown>
let members: { user_id: string; role: string; box_scope: string }[]
let grants: { space_id: string; user_id: string; access: string }[]

beforeEach(() => {
    vi.clearAllMocks()
    me = { space_id: 'sales', workspace_id: 7, col: 0, row: 0 }
    members = [
        { user_id: 'admin', role: 'admin', box_scope: 'all' },
        { user_id: 'ana', role: 'member', box_scope: 'all' },
    ]
    grants = []
    mocks.selectAll.mockImplementation((_client: unknown, table: string) => Promise.resolve({ data: table === 'workspace_members' ? members : table === 'workspace_roles' ? [] : grants, error: null }))
    mocks.selectMaybeSingle.mockImplementation((_client: unknown, table: string, _columns: unknown, filter: { id: string }) =>
        Promise.resolve({ data: table === 'agents' ? me : (BOXES.find(box => box.id === filter.id) ?? null), error: null }),
    )
    mocks.selectMany.mockImplementation((_client: unknown, table: string, _columns: unknown, filter: { id?: { neq: string } }) =>
        Promise.resolve({ data: table === 'agents' ? [{ id: 'me', name: 'Me', col: 0, row: 0 }, SAM] : BOXES.filter(box => box.id !== filter.id?.neq), error: null }),
    )
    mocks.eq.mockResolvedValue({ error: null })
    mocks.update.mockReturnValue({ eq: mocks.eq })
})

const look = () => dispatchBoardHubTool('me', 7, 'board_look', {})
const move = (args: Record<string, unknown>) => dispatchBoardHubTool('me', 7, 'board_move', args)

describe('board hub tools', () => {
    it('knows its two tools', () => {
        expect(isBoardHubTool('board_look')).toBe(true)
        expect(isBoardHubTool('board_move')).toBe(true)
        expect(isBoardHubTool('list_spaces')).toBe(false)
    })

    it('shows its cell, where it can stand, the corners as a person sees them, who stands where and the other Boxes', async () => {
        await expect(look()).resolves.toEqual({
            box: 'Sales',
            you: { col: 0, row: 0 },
            tileSpan: 2,
            cols: { min: 0, max: 6 },
            rows: { min: 0, max: 6 },
            corners: { top: { col: 0, row: 0 }, right: { col: 6, row: 0 }, bottom: { col: 6, row: 6 }, left: { col: 0, row: 6 } },
            others: [{ name: 'Sam', col: 4, row: 4 }],
            boxesYouCanMoveTo: ['Marketing'],
        })
    })

    it('says it has no cell yet when it waits off the board', async () => {
        me = { ...me, col: -100000, row: -100000 }
        await expect(look()).resolves.toMatchObject({ you: null })
    })

    it('moves to a free cell of its own Box, and only writes its own row', async () => {
        await expect(move({ col: 6, row: 0 })).resolves.toEqual({ box: 'Sales', position: { col: 6, row: 0 } })
        expect(mocks.update).toHaveBeenCalledWith({ col: 6, row: 0 })
        expect(mocks.eq).toHaveBeenCalledWith('id', 'me')
    })

    it('refuses a cell outside its Box, and says where it can stand', async () => {
        await expect(move({ col: 7, row: 0 })).rejects.toThrow('col 0 to 6, row 0 to 6')
        await expect(move({ col: -1, row: 0 })).rejects.toThrow('outside your Box')
        expect(mocks.update).not.toHaveBeenCalled()
    })

    it('refuses a cell another coworker stands on, and names it', async () => {
        await expect(move({ col: 5, row: 3 })).rejects.toThrow('Sam is already standing there.')
        expect(mocks.update).not.toHaveBeenCalled()
    })

    it('asks for a whole col and row, or a Box', async () => {
        await expect(move({ col: 1 })).rejects.toThrow('Give a whole col and row')
        await expect(move({ col: 1.5, row: 0 })).rejects.toThrow('Give a whole col and row')
    })

    it('sits in another open Box found by name, whatever the case', async () => {
        mocks.moveAgentToBox.mockResolvedValue({ ok: true, position: { col: 10, row: 0 } })
        await expect(move({ box: ' marketing ' })).resolves.toEqual({ box: 'Marketing', position: { col: 10, row: 0 } })
        expect(mocks.moveAgentToBox).toHaveBeenCalledWith('me', 'marketing', { kind: 'workspace', workspaceId: 7 })
    })

    it('passes on why a Box would not take it', async () => {
        mocks.moveAgentToBox.mockResolvedValue({ ok: false, error: 'That Box has no room left. Free a cell in it first.' })
        await expect(move({ box: 'Marketing' })).rejects.toThrow('no room left')
    })

    it('names only the Boxes it can reach when the one asked for is not one of them', async () => {
        await expect(move({ box: 'Finance' })).rejects.toThrow('No Box you can move to on your own is called "Finance". You can move on your own to: Marketing.')
        expect(mocks.moveAgentToBox).not.toHaveBeenCalled()
    })

    it('answers a restricted Box as one that does not exist, without naming it', async () => {
        await expect(move({ box: 'Legal' })).rejects.toThrow('No Box you can move to on your own is called "Legal". You can move on your own to: Marketing. Anywhere else')
        me = { ...me, space_id: 'legal', col: 0, row: 10 }
        await expect(move({ box: 'Sales' })).rejects.toThrow('ask someone who manages the Boxes')
        expect(mocks.moveAgentToBox).not.toHaveBeenCalled()
    })

    it('never takes a member to a level they do not have in its Box', async () => {
        grants = [
            { space_id: 'sales', user_id: 'ana', access: 'use' },
            { space_id: 'marketing', user_id: 'ana', access: 'manage' },
        ]
        await expect(look()).resolves.toMatchObject({ boxesYouCanMoveTo: [] })
        await expect(move({ box: 'Marketing' })).rejects.toThrow('ask someone who manages the Boxes')
        expect(mocks.moveAgentToBox).not.toHaveBeenCalled()
    })

    it('never shows it to, nor hides it from, a member who only reaches the Boxes named to them', async () => {
        members = [...members, { user_id: 'bo', role: 'member', box_scope: 'assigned' }]
        grants = [{ space_id: 'sales', user_id: 'bo', access: 'use' }]
        await expect(move({ box: 'Marketing' })).rejects.toThrow('No Box you can move to on your own is called "Marketing"')
        grants = [...grants, { space_id: 'marketing', user_id: 'bo', access: 'use' }]
        mocks.moveAgentToBox.mockResolvedValue({ ok: true, position: { col: 10, row: 0 } })
        await expect(move({ box: 'Marketing' })).resolves.toEqual({ box: 'Marketing', position: { col: 10, row: 0 } })
    })

    it('still moves inside a restricted Box', async () => {
        me = { ...me, space_id: 'legal', col: 0, row: 10 }
        await expect(move({ col: 2, row: 12 })).resolves.toEqual({ box: 'Legal', position: { col: 2, row: 12 } })
    })

    it('stays put when asked for the Box it is in', async () => {
        await expect(move({ box: 'sales' })).resolves.toMatchObject({ box: 'Sales', position: null })
        expect(mocks.moveAgentToBox).not.toHaveBeenCalled()
    })

    it('refuses a coworker of another workspace', async () => {
        me = { ...me, workspace_id: 8 }
        await expect(look()).rejects.toThrow('Coworker not found.')
        await expect(move({ col: 2, row: 2 })).rejects.toThrow('Coworker not found.')
        expect(mocks.update).not.toHaveBeenCalled()
    })
})
