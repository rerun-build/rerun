import { beforeEach, describe, expect, it, vi } from 'vitest'

const rows = vi.hoisted(() => ({ workspaces: new Map<number, Record<string, unknown>>(), organizations: new Map<string, Record<string, unknown>>(), failing: new Set<string>() }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async (_client: unknown, table: 'workspaces' | 'organizations', _columns: unknown, filter: { id: number & string }) =>
        rows.failing.has(table) ? { data: null, error: { message: `${table} unreachable` } } : { data: rows[table].get(filter.id) ?? null, error: null },
}))

const { aiHelperOn, forgetWorkspaceAiData, workspaceAiDataOf, workspaceAiRegion } = await import('./ai-data.server')

beforeEach(() => {
    forgetWorkspaceAiData()
    rows.failing.clear()
    rows.workspaces.clear()
    rows.organizations.clear()
    rows.workspaces.set(1, { organization_id: null, ai_data: { region: 'eu', helpers: {}, setBy: 'workspace' } })
    rows.workspaces.set(2, { organization_id: 'org', ai_data: { region: 'global', helpers: {}, setBy: 'workspace' } })
    rows.organizations.set('org', { name: 'Acme', ai_data: { region: 'eu', helpers: {}, workspacesMayChange: false } })
})

describe('the AI data of a workspace', () => {
    it('follows a locking organization over what its admins chose', async () => {
        expect(await workspaceAiDataOf(2)).toEqual({ settings: expect.objectContaining({ region: 'eu' }), lockedBy: 'Acme' })
    })

    it('throws on a failed read instead of falling back to the global route, and keeps nothing', async () => {
        rows.failing.add('workspaces')
        await expect(workspaceAiRegion(1)).rejects.toThrow('workspaces unreachable')
        rows.failing.clear()
        expect(await workspaceAiRegion(1)).toBe('eu')
    })

    it('throws when the organization cannot be read', async () => {
        rows.failing.add('organizations')
        await expect(workspaceAiRegion(2)).rejects.toThrow('organizations unreachable')
    })

    it('sends the decision model nothing when the settings cannot be read', async () => {
        rows.workspaces.set(3, { organization_id: null, ai_data: null })
        rows.failing.add('workspaces')
        expect(await aiHelperOn(3, 'routing')).toBe(false)
        rows.failing.clear()
        expect(await aiHelperOn(3, 'routing')).toBe(true)
    })
})
