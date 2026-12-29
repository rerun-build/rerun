import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ workspace: null as Record<string, unknown> | null, organizationSettings: null as unknown, failing: false, reads: 0 }))

vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: async () => ({ workspace: state.workspace }) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async () => {
        state.reads += 1
        return state.failing ? { data: null, error: { message: 'unreachable' } } : { data: { organization_settings: state.organizationSettings, name: 'Acme' }, error: null }
    },
}))

const { replaysTurnedOffBy, sessionReplays } = await import('./replays.server')

beforeEach(() => {
    state.workspace = null
    state.organizationSettings = null
    state.failing = false
    state.reads = 0
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('whether the screen of a session is recorded', () => {
    it('records a workspace no organization runs, without a read', async () => {
        state.workspace = { id: 7, organization_id: null, session_replays: true }
        expect(await sessionReplays()).toEqual({ workspaceId: 7, on: true })
        expect(state.reads).toBe(0)
    })

    it('records nothing once its admins turned it off, whatever the organization says', async () => {
        state.workspace = { id: 7, organization_id: null, session_replays: false }
        expect(await sessionReplays()).toEqual({ workspaceId: 7, on: false })
        state.workspace = { id: 8, organization_id: 'org', session_replays: false }
        expect(await sessionReplays()).toEqual({ workspaceId: 8, on: false })
        expect(state.reads).toBe(0)
    })

    it('follows an organization that turned it off for a workspace whose admins left it on', async () => {
        state.workspace = { id: 8, organization_id: 'org', session_replays: true }
        state.organizationSettings = { replays: false }
        expect(await sessionReplays()).toEqual({ workspaceId: 8, on: false })
        state.organizationSettings = {}
        expect(await sessionReplays()).toEqual({ workspaceId: 8, on: true })
    })

    it('records nothing when the organization part cannot be read', async () => {
        state.workspace = { id: 8, organization_id: 'org', session_replays: true }
        state.failing = true
        expect(await sessionReplays()).toEqual({ workspaceId: 8, on: false })
    })

    it('records a signed out page', async () => {
        expect(await sessionReplays()).toEqual({ workspaceId: null, on: true })
    })
})

describe('the organization that keeps the recording off', () => {
    it('names the organization that turned it off, and nobody otherwise', async () => {
        expect(await replaysTurnedOffBy({ id: 7, organization_id: null })).toBeNull()
        expect(state.reads).toBe(0)
        expect(await replaysTurnedOffBy({ id: 8, organization_id: 'org' })).toBeNull()
        state.organizationSettings = { replays: false }
        expect(await replaysTurnedOffBy({ id: 8, organization_id: 'org' })).toBe('Acme')
    })
})
