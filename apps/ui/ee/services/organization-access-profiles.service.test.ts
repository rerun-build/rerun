import { DEFAULT_WORKSPACE_SETTINGS, FULL_ACCESS, WORKSPACE_ACCESS_PRESETS, type WorkspaceSettings } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.unmock('@/lib/workspace/features.server')
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: vi.fn() }))

import { CLIENT, HAVRE, NORDLYS, organizationContext, organizationRow, organizationWorld, RIVAL, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const { assignAccessProfile, createAccessProfile, deleteAccessProfile, listAccessProfiles, listConsoleAccess, updateAccessProfile } = await import('./organization-access-profiles.service')
const { featuresOfWorkspaceRow } = await import('@/lib/workspace/features.server')

const USE_ONLY: WorkspaceSettings = { features: WORKSPACE_ACCESS_PRESETS.useOnly }
const NO_VAULT: WorkspaceSettings = { features: { ...FULL_ACCESS, vault: false } }
const SECOND = 21
const THIRD = 22
const MODELS = { allowed: null, defaultModel: null, monthlyCapUsd: 5 }

let world: OrganizationWorld
const ctx = () => organizationContext(world)
const rival = () => organizationContext(world, { organizationId: HAVRE, userId: RIVAL })
const client = (id: number) => world.rows('workspaces').find(row => row.id === id)!
// What the people of a client may use, as the hub reads it on each of their requests.
const accessOf = (id: number) => featuresOfWorkspaceRow(client(id) as never)
const nameOfProfileOf = async (id: number) => (await listAccessProfiles(ctx())).find(profile => profile.workspaceIds.includes(id))?.name ?? null

function open({ defaults = null, clients = [workspaceRow(CLIENT, { name: 'Acme' })] }: { defaults?: WorkspaceSettings | null; clients?: ReturnType<typeof workspaceRow>[] } = {}) {
    world = organizationWorld({
        organizations: [organizationRow({ workspace_defaults: defaults }), organizationRow({ id: HAVRE, name: 'Havre', slug: 'havre' })],
        workspaces: [...clients, workspaceRow(RIVAL_WORKSPACE, { name: 'Rival client', organization_id: HAVRE })],
    })
    withServiceRole(world)
}

beforeEach(() => open())

describe('the first profile of an organization', () => {
    it.each([
        ['with only its defaults', USE_ONLY],
        ['that set nothing', null],
    ])('leaves the clients of one %s with the access they had', async (_, defaults) => {
        open({
            defaults,
            clients: [workspaceRow(CLIENT), workspaceRow(SECOND, { organization_settings: { features: { ...FULL_ACCESS, brain: false } } }), workspaceRow(THIRD, { organization_settings: { models: MODELS } })],
        })
        const before = await Promise.all([CLIENT, SECOND, THIRD].map(accessOf))
        const profiles = await listAccessProfiles(ctx())
        expect(await Promise.all([CLIENT, SECOND, THIRD].map(accessOf))).toEqual(before)
        expect(profiles).toHaveLength(1)
        expect(profiles[0]).toMatchObject({ name: 'Most clients', isDefault: true, settings: defaults ?? DEFAULT_WORKSPACE_SETTINGS, workspaceIds: [CLIENT, THIRD] })
    })

    it('comes with two more for an organization that has no client and set nothing', async () => {
        open({ clients: [] })
        const profiles = await listAccessProfiles(ctx())
        expect(profiles.map(profile => [profile.name, profile.isDefault])).toEqual([
            ['Most clients', true],
            ['Hands-on clients', false],
            ['Light-touch clients', false],
        ])
        expect(profiles.every(profile => !profile.settings.features.chiefOfStaff && profile.settings.features.credits)).toBe(true)
    })

    it('is written once', async () => {
        await listAccessProfiles(ctx())
        await listAccessProfiles(ctx())
        expect(world.rows('organization_access_profiles')).toHaveLength(1)
    })
})

describe('a client on a profile', () => {
    it('takes a change of its profile at once, and not a change of another', async () => {
        const light = await createAccessProfile(ctx(), { name: 'Light', settings: USE_ONLY })
        await assignAccessProfile(ctx(), light.id, [CLIENT])
        expect(await accessOf(CLIENT)).toMatchObject({ vault: false, createCoworkers: false })

        const [byDefault] = await listAccessProfiles(ctx())
        await updateAccessProfile(ctx(), byDefault.id, { settings: { features: FULL_ACCESS } })
        expect(await accessOf(CLIENT)).toMatchObject({ createCoworkers: false })
        await updateAccessProfile(ctx(), light.id, { settings: NO_VAULT })
        expect(await accessOf(CLIENT)).toEqual(NO_VAULT.features)
    })

    it('leaves its own settings for the profile, and keeps its models', async () => {
        open({ clients: [workspaceRow(CLIENT, { organization_settings: { features: NO_VAULT.features, models: MODELS } })] })
        const profile = await createAccessProfile(ctx(), { name: 'Light', settings: USE_ONLY })
        await expect(assignAccessProfile(ctx(), profile.id, [CLIENT])).resolves.toMatchObject({ workspaceIds: [CLIENT] })
        expect(client(CLIENT)).toMatchObject({ access_profile_id: profile.id, organization_settings: { models: MODELS } })
    })

    it('is never one of another organization', async () => {
        const [ours] = await listAccessProfiles(ctx())
        await expect(assignAccessProfile(ctx(), ours.id, [CLIENT, RIVAL_WORKSPACE])).rejects.toMatchObject({ code: 'workspaceNotFound' })
        expect(client(CLIENT).access_profile_id).toBeNull()
        expect(client(RIVAL_WORKSPACE).access_profile_id).toBeNull()
    })
})

describe('the default', () => {
    it('moves without changing what a client has today', async () => {
        open({ defaults: NO_VAULT, clients: [workspaceRow(CLIENT), workspaceRow(SECOND, { organization_settings: { features: { ...FULL_ACCESS, brain: false } } })] })
        const light = await createAccessProfile(ctx(), { name: 'Light', settings: USE_ONLY })
        const before = await Promise.all([CLIENT, SECOND].map(accessOf))

        await expect(updateAccessProfile(ctx(), light.id, { isDefault: true })).resolves.toMatchObject({ isDefault: true, workspaceIds: [] })

        expect(await Promise.all([CLIENT, SECOND].map(accessOf))).toEqual(before)
        expect(await nameOfProfileOf(CLIENT)).toBe('Most clients')
        world.rows('workspaces').push(workspaceRow(THIRD))
        expect(await nameOfProfileOf(THIRD)).toBe('Light')
        expect(await accessOf(THIRD)).toMatchObject({ createCoworkers: false })
    })

    it('is what `workspace_defaults` says, for whoever still reads it', async () => {
        const [byDefault] = await listAccessProfiles(ctx())
        await updateAccessProfile(ctx(), byDefault.id, { settings: NO_VAULT })
        expect(world.rows('organizations').find(row => row.id === NORDLYS)!.workspace_defaults).toEqual(NO_VAULT)
    })
})

describe('a profile', () => {
    it('is deleted only once nobody is on it, and never while it is the default', async () => {
        const light = await createAccessProfile(ctx(), { name: 'Light', settings: USE_ONLY })
        await assignAccessProfile(ctx(), light.id, [CLIENT])
        await expect(deleteAccessProfile(ctx(), light.id)).rejects.toMatchObject({ code: 'accessProfileInUse' })
        const [byDefault] = await listAccessProfiles(ctx())
        await assignAccessProfile(ctx(), byDefault.id, [CLIENT])
        await expect(deleteAccessProfile(ctx(), byDefault.id)).rejects.toMatchObject({ code: 'accessProfileDefault' })
        await deleteAccessProfile(ctx(), light.id)
        expect((await listAccessProfiles(ctx())).map(profile => profile.name)).toEqual(['Most clients'])
    })

    it('has a name of its own, tidied', async () => {
        await expect(createAccessProfile(ctx(), { name: '  Light   touch ', settings: USE_ONLY })).resolves.toMatchObject({ name: 'Light touch', workspaceIds: [] })
        await expect(createAccessProfile(ctx(), { name: 'Light touch', settings: USE_ONLY })).rejects.toMatchObject({ code: 'accessProfileNameTaken' })
    })

    it('of another organization answers like one that does not exist', async () => {
        const [theirs] = await listAccessProfiles(rival())
        for (const attempt of [updateAccessProfile(ctx(), theirs.id, { name: 'Ours' }), deleteAccessProfile(ctx(), theirs.id), assignAccessProfile(ctx(), theirs.id, [CLIENT])]) await expect(attempt).rejects.toMatchObject({ code: 'accessProfileNotFound' })
    })

    it('does not change while the organization is suspended', async () => {
        const [profile] = await listAccessProfiles(ctx())
        world.rows('organizations')[0].status = 'suspended'
        await expect(updateAccessProfile(ctx(), profile.id, { settings: USE_ONLY })).rejects.toMatchObject({ code: 'organizationSuspended' })
        await expect(assignAccessProfile(ctx(), profile.id, [CLIENT])).rejects.toMatchObject({ code: 'organizationSuspended' })
    })
})

describe('what the console lists', () => {
    it('shows the clients on settings of their own apart, with what they may use', async () => {
        open({ clients: [workspaceRow(CLIENT), workspaceRow(SECOND, { organization_settings: { features: { ...FULL_ACCESS, vault: false } } })] })
        const { profiles, custom } = await listConsoleAccess(ctx())
        expect(profiles[0].workspaceIds).toEqual([CLIENT])
        expect(custom).toEqual([{ workspaceId: SECOND, features: { ...FULL_ACCESS, vault: false } }])
    })
})
