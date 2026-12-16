import { FULL_ACCESS, WORKSPACE_ACCESS_PRESETS } from '@rerun/contracts'
import { describe, expect, it, vi } from 'vitest'

const rows = vi.hoisted(() => ({ organizations: {} as Record<string, unknown>, workspaces: {} as Record<string, unknown> }))

vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async (_client: unknown, table: 'organizations' | 'workspaces') => ({ data: rows[table], error: null }),
}))
vi.mock('./organization-context.service', () => ({ requireOrganizationWorkspace: vi.fn(async () => {}) }))

const { loadWorkspaceAccess, loadWorkspaceReplays, saveWorkspaceAccess, saveWorkspaceReplays } = await import('./organization-workspace-access.service')

const written: Record<string, unknown>[] = []
const supabase = {
    from: () => ({
        update: (row: Record<string, unknown>) => {
            written.push(row)
            const chain = { eq: () => chain, then: (resolve: (value: { error: null }) => void) => resolve({ error: null }) }
            return chain
        },
    }),
}
const ctx = { organization: { id: 'org', status: 'active' }, supabase } as unknown as Parameters<typeof loadWorkspaceAccess>[0]

describe('loadWorkspaceAccess', () => {
    it('follows the defaults of the organization while the workspace has no settings of its own', async () => {
        rows.organizations = { workspace_defaults: { features: WORKSPACE_ACCESS_PRESETS.useOnly } }
        rows.workspaces = { organization_settings: null }

        expect(await loadWorkspaceAccess(ctx, 1)).toEqual({ followsDefaults: true, settings: { features: WORKSPACE_ACCESS_PRESETS.useOnly } })
    })

    // A feature its settings do not name is open for the hub (`workspaceFeaturesOf`), but for the Chief of
    // Staff, closed until given: the console says the same.
    it('reads settings of its own as the hub does, whatever the defaults', async () => {
        rows.organizations = { workspace_defaults: { features: WORKSPACE_ACCESS_PRESETS.useOnly } }
        rows.workspaces = { organization_settings: { features: { vault: false } } }

        expect(await loadWorkspaceAccess(ctx, 1)).toEqual({ followsDefaults: false, settings: { features: { ...FULL_ACCESS, chiefOfStaff: false, vault: false } } })
    })

    // Access and Models follow the organization each on their own: models of its own leave the access on the defaults.
    it('follows the access defaults while the workspace only has models of its own', async () => {
        rows.organizations = { workspace_defaults: { features: WORKSPACE_ACCESS_PRESETS.useOnly } }
        rows.workspaces = { organization_settings: { models: { allowed: null, defaultModel: null, monthlyCapUsd: 5 } } }

        expect(await loadWorkspaceAccess(ctx, 1)).toMatchObject({ followsDefaults: true })
    })
})

describe('saveWorkspaceAccess', () => {
    it('keeps the models of the workspace when its access goes back to the defaults', async () => {
        const models = { allowed: ['rerun-max'], defaultModel: 'rerun-max', monthlyCapUsd: 5 }
        rows.organizations = { workspace_defaults: null }
        rows.workspaces = { organization_settings: { features: FULL_ACCESS, models } }
        written.length = 0

        await saveWorkspaceAccess(ctx, 1, null)

        expect(written[0]).toEqual({ organization_settings: { models } })
    })

    it('clears the column once nothing of its own is left', async () => {
        rows.organizations = { workspace_defaults: null }
        rows.workspaces = { organization_settings: { features: FULL_ACCESS } }
        written.length = 0

        await saveWorkspaceAccess(ctx, 1, null)

        expect(written[0]).toEqual({ organization_settings: null })
    })
})

describe('workspace replays', () => {
    it('records the screen until the organization turns it off, without touching the access', async () => {
        rows.workspaces = { organization_settings: { features: FULL_ACCESS } }
        expect(await loadWorkspaceReplays(ctx, 1)).toBe(true)
        written.length = 0

        await saveWorkspaceReplays(ctx, 1, false)

        expect(written[0]).toEqual({ organization_settings: { features: FULL_ACCESS, replays: false } })
    })

    it('leaves nothing stored once replays are back on', async () => {
        rows.workspaces = { organization_settings: { replays: false } }
        expect(await loadWorkspaceReplays(ctx, 1)).toBe(false)
        written.length = 0

        await saveWorkspaceReplays(ctx, 1, true)

        expect(written[0]).toEqual({ organization_settings: null })
    })

    it('refuses a change while the organization is suspended', async () => {
        const suspended = { ...ctx, organization: { id: 'org', status: 'suspended' } } as typeof ctx
        await expect(saveWorkspaceReplays(suspended, 1, false)).rejects.toThrow()
    })
})
