import { FULL_ACCESS, WORKSPACE_ACCESS_PRESETS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

import { CLIENT, organizationContext, organizationRow, organizationWorld, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const { loadWorkspaceAccess, loadWorkspaceReplays, saveOrganizationDefaults, saveWorkspaceAccess, saveWorkspaceReplays } = await import('./organization-workspace-access.service')
const { assignAccessProfile, createAccessProfile } = await import('./organization-access-profiles.service')

const USE_ONLY = { features: WORKSPACE_ACCESS_PRESETS.useOnly }
const MODELS = { allowed: ['rerun-max'], defaultModel: 'rerun-max', monthlyCapUsd: 5 }

let world: OrganizationWorld
const ctx = () => organizationContext(world)
const stored = () => world.rows('workspaces').find(row => row.id === CLIENT)!.organization_settings

function open(settings: unknown = null, defaults: unknown = USE_ONLY) {
    world = organizationWorld({ organizations: [organizationRow({ workspace_defaults: defaults })], workspaces: [workspaceRow(CLIENT, { organization_settings: settings })] })
    withServiceRole(world)
}

beforeEach(() => open())

describe('loadWorkspaceAccess', () => {
    it('follows the default profile of the organization while the workspace has nothing of its own', async () => {
        expect(await loadWorkspaceAccess(ctx(), CLIENT)).toEqual({ followsDefaults: true, profile: { id: expect.any(String), name: 'Most clients' }, settings: USE_ONLY })
    })

    it('says which profile the workspace is on', async () => {
        const profile = await createAccessProfile(ctx(), { name: 'Hands-on', settings: { features: FULL_ACCESS } })
        await assignAccessProfile(ctx(), profile.id, [CLIENT])
        expect(await loadWorkspaceAccess(ctx(), CLIENT)).toEqual({ followsDefaults: false, profile: { id: profile.id, name: 'Hands-on' }, settings: { features: FULL_ACCESS } })
    })

    // A feature its settings do not name is open for the hub (`workspaceFeaturesOf`), but for the Chief of
    // Staff, closed until given: the console says the same.
    it('reads settings of its own as the hub does, whatever the defaults', async () => {
        open({ features: { vault: false } })
        expect(await loadWorkspaceAccess(ctx(), CLIENT)).toEqual({ followsDefaults: false, profile: null, settings: { features: { ...FULL_ACCESS, chiefOfStaff: false, vault: false } } })
    })

    // Access and Models follow the organization each on their own: models of its own leave the access on the defaults.
    it('follows the access defaults while the workspace only has models of its own', async () => {
        open({ models: MODELS })
        expect(await loadWorkspaceAccess(ctx(), CLIENT)).toMatchObject({ followsDefaults: true, settings: USE_ONLY })
    })

    it('knows nothing of a workspace of another organization', async () => {
        await expect(loadWorkspaceAccess(ctx(), RIVAL_WORKSPACE)).rejects.toMatchObject({ code: 'workspaceNotFound' })
    })
})

describe('saveWorkspaceAccess', () => {
    it('keeps the models of the workspace when its access goes back to the defaults', async () => {
        open({ features: FULL_ACCESS, models: MODELS })
        await expect(saveWorkspaceAccess(ctx(), CLIENT, null)).resolves.toMatchObject({ followsDefaults: true, settings: USE_ONLY })
        expect(stored()).toEqual({ models: MODELS })
    })

    it('clears the column once nothing of its own is left', async () => {
        open({ features: FULL_ACCESS })
        await saveWorkspaceAccess(ctx(), CLIENT, null)
        expect(stored()).toBeNull()
    })

    it('gives the workspace settings of its own, which a change of the defaults no longer reaches', async () => {
        await saveWorkspaceAccess(ctx(), CLIENT, { features: { ...FULL_ACCESS, vault: false } })
        await saveOrganizationDefaults(ctx(), USE_ONLY)
        expect(await loadWorkspaceAccess(ctx(), CLIENT)).toEqual({ followsDefaults: false, profile: null, settings: { features: { ...FULL_ACCESS, vault: false } } })
    })
})

describe('workspace replays', () => {
    it('records the screen until the organization turns it off, without touching the access', async () => {
        open({ features: FULL_ACCESS })
        expect(await loadWorkspaceReplays(ctx(), CLIENT)).toBe(true)
        await saveWorkspaceReplays(ctx(), CLIENT, false)
        expect(stored()).toEqual({ features: FULL_ACCESS, replays: false })
    })

    it('leaves nothing stored once replays are back on', async () => {
        open({ replays: false })
        expect(await loadWorkspaceReplays(ctx(), CLIENT)).toBe(false)
        await saveWorkspaceReplays(ctx(), CLIENT, true)
        expect(stored()).toBeNull()
    })

    it('refuses a change while the organization is suspended', async () => {
        world.rows('organizations')[0].status = 'suspended'
        await expect(saveWorkspaceReplays(ctx(), CLIENT, false)).rejects.toMatchObject({ code: 'organizationSuspended' })
    })
})
