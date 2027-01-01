import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_ROLE_PERMISSIONS } from '@rerun/contracts'

import type { Actor } from '@/app/api/_auth/access'
import { legacyPermissions } from '@/lib/auth/role-permissions'
import { UNPLACED_COL } from '@/lib/board/iso'

const mocks = vi.hoisted(() => ({
    readSpaceAccess: vi.fn(),
    selectSingle: vi.fn(),
    selectMany: vi.fn(),
    update: vi.fn(),
    growBox: vi.fn(),
    syncCoworkerBoxes: vi.fn(),
    emitCoworkerChange: vi.fn(),
}))

vi.mock('@/app/api/_auth/access', () => ({
    BOX_MANAGE_ONLY: 'boxManagerOnly',
    BOX_NOT_FOUND: 'boxNotFound',
    COWORKER_NOT_FOUND: 'coworkerNotFound',
    actorPermissions: (actor: Actor) => (actor.kind === 'user' ? (actor.permissions ?? legacyPermissions(actor.role)) : legacyPermissions('admin')),
    enforce: vi.fn(),
    readSpaceAccess: mocks.readSpaceAccess,
}))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionAt: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({}))
vi.mock('@/lib/apps/coworker-apps', () => ({ removeCoworkerApps: vi.fn() }))
vi.mock('@/lib/apps/slack/profile', () => ({ followCoworkerInSlack: vi.fn() }))
vi.mock('@/lib/apps/teams/refresh', () => ({ followCoworkerInTeams: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/agent-timezone.service', () => ({ workspaceTimezoneFor: vi.fn() }))
vi.mock('@/app/api/_services/coworker-language.service', () => ({ coworkerLanguageFor: vi.fn() }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ syncCoworkerBoxes: mocks.syncCoworkerBoxes }))
vi.mock('./capacity.service', () => ({ PLAN_LIMIT_REASON: 'plan_limit', hasFreeAgentSlot: vi.fn() }))
vi.mock('./space.service', () => ({ getSpaceConnection: vi.fn() }))
vi.mock('./workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitCoworkerChange: mocks.emitCoworkerChange, emitCoworkerDeleted: vi.fn() }))
// A Box grows through a conditional write, `.eq` per bound it was read with, then `.select`.
function growthWrite(payload: unknown) {
    const chain = { eq: () => chain, select: () => mocks.growBox(payload) }
    return chain
}
vi.mock('@/supabase/serviceRole', () => ({
    createServiceRoleClient: () => ({
        from: (table: string) => ({ update: (payload: unknown) => (table === 'spaces' ? growthWrite(payload) : { eq: () => mocks.update(payload) }) }),
    }),
}))
vi.mock('@/supabase/supabase-helpers', () => ({ selectSingle: mocks.selectSingle, selectMany: mocks.selectMany, selectMaybeSingle: vi.fn() }))

const { moveAgentToBox } = await import('./agent.service')

const ADMIN: Actor = { kind: 'user', userId: 'u-ada', workspaceId: 7, role: 'admin', boxScope: 'all' }
const TARGET = { workspace_id: 7, col_start: 0, row_start: 0, col_end: 7, row_end: 7 }
// Every anchor of an 8×8 Box taken by a 2×2 coworker.
const FULL = Array.from({ length: 16 }, (_, i) => ({ col: (i % 4) * 2, row: Math.floor(i / 4) * 2 }))
const box = (colStart: number, rowStart: number) => ({ col_start: colStart, row_start: rowStart, col_end: colStart + 7, row_end: rowStart + 7 })
// Four Boxes against the four faces of TARGET: it has nowhere to grow.
const BOXED_IN = [box(9, 0), box(-9, 0), box(0, 9), box(0, -9)]

function readRows(organizationId: string | null, occupants: { col: number; row: number }[], neighbours: ReturnType<typeof box>[] = []) {
    mocks.selectSingle.mockImplementation(async (_client: unknown, table: string) => {
        if (table === 'agents') return { data: { space_id: 'from', workspace_id: 7 } }
        if (table === 'spaces') return { data: TARGET }
        return { data: { organization_id: organizationId } }
    })
    mocks.selectMany.mockImplementation(async (_client: unknown, table: string) => ({ data: table === 'spaces' ? neighbours : occupants }))
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.readSpaceAccess.mockResolvedValue('manage')
    mocks.update.mockResolvedValue({ error: null })
    mocks.growBox.mockResolvedValue({ data: [{ id: 'full' }], error: null })
})

describe('moveAgentToBox into a full Box', () => {
    it('grows the Box by one strip and seats the coworker in it', async () => {
        readRows(null, FULL)
        await expect(moveAgentToBox('scout', 'full', ADMIN)).resolves.toEqual({ ok: true, position: { col: 8, row: 0 } })
        expect(mocks.growBox).toHaveBeenCalledWith({ col_start: 0, row_start: 0, col_end: 9, row_end: 7 })
        expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ space_id: 'full', col: 8, row: 0 }))
    })

    it('takes the coworker unplaced in a workspace an organization runs, which has no grid to make room on', async () => {
        readRows('org-1', FULL, BOXED_IN)
        await expect(moveAgentToBox('scout', 'full', ADMIN)).resolves.toEqual({ ok: true, position: { col: UNPLACED_COL, row: UNPLACED_COL } })
        expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ space_id: 'full', col: UNPLACED_COL, row: UNPLACED_COL }))
    })

    it('refuses it in a workspace with a board when the Box cannot grow, where the coworker keeps its place', async () => {
        readRows(null, FULL, BOXED_IN)
        await expect(moveAgentToBox('scout', 'full', ADMIN)).resolves.toMatchObject({ ok: false, code: 'boxFull' })
        expect(mocks.update).not.toHaveBeenCalled()
    })

    it('still takes the free cell of a Box with room, whatever the workspace', async () => {
        readRows('org-1', FULL.slice(1))
        await expect(moveAgentToBox('scout', 'roomy', ADMIN)).resolves.toEqual({ ok: true, position: { col: 0, row: 0 } })
        expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ space_id: 'roomy', col: 0, row: 0 }))
    })
})

describe('who may move a coworker between two Boxes', () => {
    const named = (role: 'viewer' | 'member'): Actor => ({ kind: 'user', userId: `u-${role}`, workspaceId: 7, role: 'member', boxScope: 'assigned', permissions: new Set(DEFAULT_ROLE_PERMISSIONS[role]) })

    it('refuses a Viewer named `manage` on both Boxes, and leaves the coworker where it is', async () => {
        readRows(null, FULL.slice(1))
        await expect(moveAgentToBox('scout', 'roomy', named('viewer'))).resolves.toMatchObject({ ok: false, code: 'missingPermission' })
        expect(mocks.update).not.toHaveBeenCalled()
    })

    it('lets a Member who manages both Boxes move it', async () => {
        readRows(null, FULL.slice(1))
        await expect(moveAgentToBox('scout', 'roomy', named('member'))).resolves.toMatchObject({ ok: true })
    })
})
