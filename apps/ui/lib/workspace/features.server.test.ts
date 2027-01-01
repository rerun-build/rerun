import { FULL_ACCESS, WORKSPACE_ACCESS_PRESETS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.unmock('@/lib/workspace/features.server')

const rows = vi.hoisted(() => ({ workspaces: new Map<number, Record<string, unknown>>(), organizations: new Map<string, Record<string, unknown>>(), organization_access_profiles: new Map<string, Record<string, unknown>>(), down: null as string | null }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async (_client: unknown, table: 'workspaces' | 'organizations' | 'organization_access_profiles', _columns: unknown, { id, organization_id }: { id: number & string; organization_id?: string }) => {
        if (rows.down === table) return { data: null, error: { message: 'timeout' } }
        const row = rows[table].get(id)
        return { data: row && (organization_id === undefined || row.organization_id === organization_id) ? row : null }
    },
}))
vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: vi.fn() }))

const { assertToolAllowed, featuresForActor, FeatureUnavailableError, turnRulesFor, workspaceFeaturesOf } = await import('./features.server')

const MEMBER = { kind: 'user', userId: 'u1', workspaceId: 2, role: 'admin', boxScope: 'all' } as const
const STAFF = { ...MEMBER, organizationStaff: true } as const

beforeEach(() => {
    rows.down = null
    rows.workspaces.clear()
    rows.organizations.clear()
    rows.organization_access_profiles.clear()
    rows.workspaces.set(1, { organization_id: null, organization_settings: null })
    rows.workspaces.set(2, { organization_id: 'org', organization_settings: null })
    rows.workspaces.set(3, { organization_id: 'org', organization_settings: { features: { ...FULL_ACCESS, vault: false } } })
    rows.organizations.set('org', { workspace_defaults: { features: WORKSPACE_ACCESS_PRESETS.useOnly } })
})

describe('workspaceFeaturesOf', () => {
    it('opens everything where no organization runs the workspace', async () => {
        expect(await workspaceFeaturesOf(1)).toEqual(FULL_ACCESS)
    })

    it('follows the organization defaults until the workspace has settings of its own', async () => {
        expect(await workspaceFeaturesOf(2)).toEqual(WORKSPACE_ACCESS_PRESETS.useOnly)
        expect(await workspaceFeaturesOf(3)).toEqual({ ...FULL_ACCESS, vault: false })
    })

    it('gives what an organization that set nothing always gave', async () => {
        rows.organizations.set('org', { workspace_defaults: null })
        expect(await workspaceFeaturesOf(2)).toEqual({ ...FULL_ACCESS, chiefOfStaff: false })
    })
})

describe('a workspace on an access profile', () => {
    beforeEach(() => {
        rows.organization_access_profiles.set('hands-on', { organization_id: 'org', settings: { features: { ...FULL_ACCESS, billing: false } } })
        rows.organization_access_profiles.set('theirs', { organization_id: 'other', settings: { features: FULL_ACCESS } })
    })

    it('follows its profile rather than the defaults', async () => {
        rows.workspaces.set(2, { organization_id: 'org', organization_settings: null, access_profile_id: 'hands-on' })
        expect(await workspaceFeaturesOf(2)).toEqual({ ...FULL_ACCESS, billing: false })
    })

    it('keeps settings of its own before its profile', async () => {
        rows.workspaces.set(2, { organization_id: 'org', organization_settings: { features: { ...FULL_ACCESS, vault: false } }, access_profile_id: 'hands-on' })
        expect(await workspaceFeaturesOf(2)).toEqual({ ...FULL_ACCESS, vault: false })
    })

    it.each(['workspaces', 'organization_access_profiles', 'organizations'])('gives nothing while %s cannot be read', async table => {
        rows.workspaces.set(2, { organization_id: 'org', organization_settings: null, access_profile_id: table === 'organizations' ? null : 'hands-on' })
        rows.down = table
        await expect(workspaceFeaturesOf(2)).rejects.toThrow('timeout')
    })

    it.each(['gone', 'theirs'])('falls back on the defaults when the profile is %s', async profileId => {
        rows.workspaces.set(2, { organization_id: 'org', organization_settings: null, access_profile_id: profileId })
        expect(await workspaceFeaturesOf(2)).toEqual(WORKSPACE_ACCESS_PRESETS.useOnly)
    })
})

describe('the guards', () => {
    it('refuses a closed tool to the client, never to the organization team', async () => {
        await expect(assertToolAllowed(MEMBER, 'create_agent')).rejects.toBeInstanceOf(FeatureUnavailableError)
        await expect(assertToolAllowed(STAFF, 'create_agent')).resolves.toBeUndefined()
        expect(await featuresForActor(STAFF)).toEqual({ ...FULL_ACCESS, chiefOfStaff: false })
    })

    it('closes the credits for the organization team too, since nothing runs on them there', async () => {
        rows.workspaces.set(2, { organization_id: 'org', organization_settings: { features: { ...FULL_ACCESS, credits: false } } })
        expect(await featuresForActor(STAFF)).toEqual({ ...FULL_ACCESS, credits: false })
    })

    it('lets through what needs nothing', async () => {
        await expect(assertToolAllowed(MEMBER, 'list_agents')).resolves.toBeUndefined()
    })
})

describe('turnRulesFor', () => {
    it('takes the model choice and the make-up away from the client of a use only workspace', async () => {
        expect(await turnRulesFor(MEMBER)).toEqual({ modelChoice: false, privateSetup: true })
    })

    it('holds nothing back from the organization team, nor where no organization runs the workspace', async () => {
        expect(await turnRulesFor(STAFF)).toEqual({ modelChoice: true, privateSetup: false })
        expect(await turnRulesFor({ ...MEMBER, workspaceId: 1 })).toEqual({ modelChoice: true, privateSetup: false })
    })
})
