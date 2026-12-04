import { FULL_ACCESS, WORKSPACE_ACCESS_PRESETS } from '@rerun/contracts'
import { describe, expect, it, vi } from 'vitest'

const rows = vi.hoisted(() => ({ organizations: {} as Record<string, unknown>, workspaces: {} as Record<string, unknown> }))

vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async (_client: unknown, table: 'organizations' | 'workspaces') => ({ data: rows[table], error: null }),
}))
vi.mock('./organization-context.service', () => ({ requireOrganizationWorkspace: vi.fn(async () => {}) }))

const { loadWorkspaceAccess } = await import('./organization-workspace-access.service')

const ctx = { organization: { id: 'org', status: 'active' }, supabase: {} } as unknown as Parameters<typeof loadWorkspaceAccess>[0]

describe('loadWorkspaceAccess', () => {
    it('follows the defaults of the organization while the workspace has no settings of its own', async () => {
        rows.organizations = { workspace_defaults: { features: WORKSPACE_ACCESS_PRESETS.useOnly } }
        rows.workspaces = { organization_settings: null }

        expect(await loadWorkspaceAccess(ctx, 1)).toEqual({ followsDefaults: true, settings: { features: WORKSPACE_ACCESS_PRESETS.useOnly } })
    })

    // A feature its settings do not name is open for the hub (`workspaceFeaturesOf`): the console says the same.
    it('reads settings of its own as the hub does, whatever the defaults', async () => {
        rows.organizations = { workspace_defaults: { features: WORKSPACE_ACCESS_PRESETS.useOnly } }
        rows.workspaces = { organization_settings: { features: { vault: false } } }

        expect(await loadWorkspaceAccess(ctx, 1)).toEqual({ followsDefaults: false, settings: { features: { ...FULL_ACCESS, vault: false } } })
    })
})
