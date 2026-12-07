import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { UNPLACED_COL } from '@/lib/board/iso'

const mocks = vi.hoisted(() => ({
    readSpaceAccess: vi.fn(),
    selectSingle: vi.fn(),
    selectMany: vi.fn(),
    update: vi.fn(),
    syncCoworkerBoxes: vi.fn(),
    emitCoworkerChange: vi.fn(),
}))

vi.mock('@/app/api/_auth/access', () => ({
    BOX_MANAGE_ONLY: 'boxManagerOnly',
    BOX_NOT_FOUND: 'boxNotFound',
    COWORKER_NOT_FOUND: 'coworkerNotFound',
    enforce: vi.fn(),
    readSpaceAccess: mocks.readSpaceAccess,
}))
vi.mock('@/lib/engine/client', () => ({}))
vi.mock('@/lib/apps/slack/connections', () => ({ removeCoworkerSlackApps: vi.fn() }))
vi.mock('@/lib/apps/slack/profile', () => ({ followCoworkerInSlack: vi.fn() }))
vi.mock('@/app/api/_services/agent-timezone.service', () => ({ workspaceTimezoneFor: vi.fn() }))
vi.mock('@/app/api/_services/coworker-language.service', () => ({ coworkerLanguageFor: vi.fn() }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ syncCoworkerBoxes: mocks.syncCoworkerBoxes }))
vi.mock('./capacity.service', () => ({ PLAN_LIMIT_REASON: 'plan_limit', hasFreeAgentSlot: vi.fn() }))
vi.mock('./space.service', () => ({ getSpaceConnection: vi.fn() }))
vi.mock('./workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitCoworkerChange: mocks.emitCoworkerChange, emitCoworkerDeleted: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({
    createServiceRoleClient: () => ({ from: () => ({ update: (payload: unknown) => ({ eq: () => mocks.update(payload) }) }) }),
}))
vi.mock('@/supabase/supabase-helpers', () => ({ selectSingle: mocks.selectSingle, selectMany: mocks.selectMany, selectMaybeSingle: vi.fn() }))

const { moveAgentToBox } = await import('./agent.service')

const ADMIN: Actor = { kind: 'user', userId: 'u-ada', workspaceId: 7, role: 'admin', boxScope: 'all' }
const TARGET = { col_start: 0, row_start: 0, col_end: 7, row_end: 7 }
// Every anchor of an 8×8 Box taken by a 2×2 coworker.
const FULL = Array.from({ length: 16 }, (_, i) => ({ col: (i % 4) * 2, row: Math.floor(i / 4) * 2 }))

function readRows(organizationId: string | null, occupants: { col: number; row: number }[]) {
    mocks.selectSingle.mockImplementation(async (_client: unknown, table: string) => {
        if (table === 'agents') return { data: { space_id: 'from', workspace_id: 7 } }
        if (table === 'spaces') return { data: TARGET }
        return { data: { organization_id: organizationId } }
    })
    mocks.selectMany.mockResolvedValue({ data: occupants })
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.readSpaceAccess.mockResolvedValue('manage')
    mocks.update.mockResolvedValue({ error: null })
})

describe('moveAgentToBox into a full Box', () => {
    it('takes the coworker unplaced in a workspace an organization runs, which has no grid to make room on', async () => {
        readRows('org-1', FULL)
        await expect(moveAgentToBox('scout', 'full', ADMIN)).resolves.toEqual({ ok: true, position: { col: UNPLACED_COL, row: UNPLACED_COL } })
        expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ space_id: 'full', col: UNPLACED_COL, row: UNPLACED_COL }))
    })

    it('refuses it in a workspace with a board, where the coworker keeps its place', async () => {
        readRows(null, FULL)
        await expect(moveAgentToBox('scout', 'full', ADMIN)).resolves.toMatchObject({ ok: false, code: 'boxFull' })
        expect(mocks.update).not.toHaveBeenCalled()
    })

    it('still takes the free cell of a Box with room, whatever the workspace', async () => {
        readRows('org-1', FULL.slice(1))
        await expect(moveAgentToBox('scout', 'roomy', ADMIN)).resolves.toEqual({ ok: true, position: { col: 0, row: 0 } })
        expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ space_id: 'roomy', col: 0, row: 0 }))
    })
})
