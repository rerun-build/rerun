import { RERUN_MODELS, type AiLevelInput, type RerunTier } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

import type { MemoryRow } from '@/ee/test/memory-database'
import { ADMIN, CLIENT, HAVRE, NORDLYS, organizationContext, organizationRow, organizationWorld, RIVAL, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const { assignAiProfile, createAiProfile, deleteAiProfile, listAiProfiles, loadAiModelsPage, requireAiProfile, updateAiProfile } = await import('./organization-ai-profiles.service')
const { createModelKey, organizationModelKeySealer } = await import('./organization-model-keys.service')
const { openModelKey, workspaceModelPlanOf } = await import('./organization-workspace-models.service')
const { allowedEntries, defaultEntry, keyOfLevel } = await import('@/ee/lib/llm/workspace-model-route')

process.env.SUPABASE_SECRET_KEY ??= 'test-service-key'

const SECOND = 21
const THIRD = 22
const KIMI = { id: 'kimi', name: 'Kimi', description: 'Long files', model: 'moonshotai/kimi-k2', contextLength: 262_144, tier: null }
const AGENCY_KEY = 'sk-or-v1-agency-key-aaaa'
const CLIENT_KEY = 'sk-or-v1-client-key-cccc'
const sealed = (key: string) => ({ model_key_sealed: organizationModelKeySealer.seal(key), model_key_hint: key.slice(-4) })
const OWN_MODELS = { allowed: [RERUN_MODELS.fast, 'kimi'], defaultModel: 'kimi', monthlyCapUsd: 5 }

const onCredits = (tier: RerunTier): AiLevelInput => ({ id: RERUN_MODELS[tier], name: null, description: null, model: null, tier, keyId: null })
const onKey = (keyId: string, model: string, id = 'kimi'): AiLevelInput => ({ id, name: 'Kimi', description: null, model, keyId })

let world: OrganizationWorld
const ctx = () => organizationContext(world)
const member = () => organizationContext(world, { role: 'admin', userId: ADMIN })
const rival = () => organizationContext(world, { organizationId: HAVRE, userId: RIVAL })
const client = (id: number) => world.rows('workspaces').find(row => row.id === id)!
const columns = () => world.rows('organizations').find(row => row.id === NORDLYS)!
const addKey = (name = 'Agency', key = AGENCY_KEY) => createModelKey(ctx(), { name, key })

function open(organization: MemoryRow = {}, clients: MemoryRow[] = [workspaceRow(CLIENT, { name: 'Acme' })]) {
    world = withServiceRole(
        organizationWorld({
            organizations: [organizationRow(organization), organizationRow({ id: HAVRE, name: 'Havre', slug: 'havre' })],
            workspaces: [...clients, workspaceRow(RIVAL_WORKSPACE, { name: 'Rival client', organization_id: HAVRE })],
        }),
    )
}

// All the relay serves a client: each level it may call, the model behind it, the key that pays for it (null: the
// credits), the one new coworkers start on, and its cap.
async function servedTo(id: number) {
    const plan = (await workspaceModelPlanOf(id))!
    const levels = allowedEntries(plan).map(level => {
        const key = keyOfLevel(plan, level)
        return { id: level.id, name: level.name, description: level.description, model: level.model, contextLength: level.contextLength, paidBy: key && openModelKey(key), error: key?.error ?? null }
    })
    return { levels, first: defaultEntry(plan)?.id, capMicros: plan.capMicros }
}

beforeEach(() => {
    open()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input =>
        String(input).endsWith('/models') ? Response.json({ data: [{ id: 'moonshotai/kimi-k2', context_length: 262_144 }, { id: 'openai/gpt-x', context_length: 400_000 }], total_count: 2 }) : Response.json({ data: {} }),
    )
})

afterEach(() => vi.restoreAllMocks())

describe('the first profile of an organization', () => {
    const catalog = [{ id: RERUN_MODELS.smart, name: 'Deep', description: null, model: 'openai/gpt-x', contextLength: 400_000, tier: 'smart' }, KIMI]

    it.each<[string, MemoryRow]>([
        ['that never set anything', {}],
        ['on the credits, with a catalogue left from a key it removed', { model_catalog: catalog, model_monthly_cap_micros: 9_000_000 }],
        ['on the credits, with a key it does not use', { ...sealed(AGENCY_KEY), model_catalog: catalog }],
        ['on its key and the three tiers', { ...sealed(AGENCY_KEY), model_source: 'own_key', model_tiers: { smart: 'openai/gpt-x' } }],
        ['on its key, with a catalogue, a cap and a refusal', { ...sealed(AGENCY_KEY), model_source: 'own_key', model_key_error: 'out_of_funds', model_catalog: catalog, model_monthly_cap_micros: 50_000_000 }],
    ])('changes nothing for the clients of one %s', async (_, organization) => {
        open(organization, [
            workspaceRow(CLIENT),
            workspaceRow(SECOND, { ...sealed(CLIENT_KEY), organization_settings: { models: { allowed: null, defaultModel: null, monthlyCapUsd: null } } }),
            workspaceRow(THIRD, { organization_settings: { models: OWN_MODELS } }),
        ])
        const clients = [CLIENT, SECOND, THIRD]
        const before = await Promise.all(clients.map(servedTo))
        const hubBefore = { ...columns() }

        const profiles = await listAiProfiles(ctx())

        expect(await Promise.all(clients.map(servedTo))).toEqual(before)
        expect(columns()).toEqual(hubBefore)
        expect(profiles).toHaveLength(1)
        expect(profiles[0]).toMatchObject({ isDefault: true, workspaceIds: [CLIENT] })
        expect(world.rows('organization_model_keys')).toHaveLength(organization.model_key_sealed ? 1 : 0)
    })

    it('is written once, and never by a read of what a client runs', async () => {
        await servedTo(CLIENT)
        expect(world.rows('organization_ai_profiles')).toHaveLength(0)
        await Promise.all([listAiProfiles(ctx()), listAiProfiles(ctx())])
        await listAiProfiles(ctx())
        expect(world.rows('organization_ai_profiles')).toHaveLength(1)
    })

    it('leaves what a hub of the version before reads in step with the default', async () => {
        const key = await addKey()
        const [standard] = await listAiProfiles(ctx())
        await updateAiProfile(ctx(), standard.id, { levels: [onKey(key.id, 'moonshotai/kimi-k2')] })
        expect(columns()).toMatchObject({ model_source: 'own_key', model_key_hint: 'aaaa' })
        expect(organizationModelKeySealer.open(columns().model_key_sealed as string)).toBe(AGENCY_KEY)

        await updateAiProfile(ctx(), standard.id, { levels: [onCredits('fast'), onKey(key.id, 'moonshotai/kimi-k2')] })
        expect(columns()).toMatchObject({ model_source: 'rerun_credit' })
    })
})

describe('the levels of a profile', () => {
    it('each say what pays for them', async () => {
        const [agency, other] = [await addKey(), await addKey('Other', 'sk-or-v1-other-key-bbbb')]
        const profile = await createAiProfile(ctx(), { name: ' Premium  clients ', levels: [onCredits('fast'), onKey(agency.id, 'moonshotai/kimi-k2'), { ...onKey(other.id, 'openai/gpt-x', RERUN_MODELS.smart), name: null }] })
        expect(profile).toMatchObject({ name: 'Premium clients', isDefault: false, workspaceIds: [] })

        await assignAiProfile(ctx(), profile.id, [CLIENT])

        expect((await servedTo(CLIENT)).levels.map(level => [level.id, level.model, level.paidBy])).toEqual([
            [RERUN_MODELS.fast, null, null],
            ['kimi', 'moonshotai/kimi-k2', AGENCY_KEY],
            [RERUN_MODELS.smart, 'openai/gpt-x', 'sk-or-v1-other-key-bbbb'],
        ])
    })

    it('run Rerun’s own model on the credits, whatever is sent', async () => {
        const profile = await createAiProfile(ctx(), { name: 'Light', levels: [{ ...onCredits('fast'), model: 'openai/gpt-x' }] })
        expect(profile.levels).toMatchObject([{ id: RERUN_MODELS.fast, model: null, keyId: null }])
    })

    it.each<[string, (keyId: string, rivalKeyId: string) => AiLevelInput[], string]>([
        ['a model of its own on the credits', () => [{ ...onCredits('fast'), id: 'kimi', tier: null, model: 'moonshotai/kimi-k2' }], 'aiLevelNeedsKey'],
        ['the same tier twice', () => [onCredits('fast'), onCredits('fast')], 'aiLevelIncomplete'],
        ['a model OpenRouter does not list', keyId => [onKey(keyId, 'moonshotai/kimi-k9')], 'organizationModelUnknown'],
        ['the key of another organization', (_, rivalKeyId) => [onKey(rivalKeyId, 'moonshotai/kimi-k2')], 'organizationModelKeyNotFound'],
    ])('refuse %s, and write nothing', async (_, levels, code) => {
        const key = await addKey()
        const theirs = await createModelKey(rival(), { name: 'Theirs', key: 'sk-or-v1-rival-key-dddd' })
        const before = await listAiProfiles(ctx())

        await expect(createAiProfile(ctx(), { name: 'New', levels: levels(key.id, theirs.id) })).rejects.toMatchObject({ code })

        expect(await listAiProfiles(ctx())).toEqual(before)
    })

    it('reach every client on the profile at once, and no other', async () => {
        open({}, [workspaceRow(CLIENT), workspaceRow(SECOND)])
        const light = await createAiProfile(ctx(), { name: 'Light', levels: [onCredits('fast')] })
        await assignAiProfile(ctx(), light.id, [CLIENT])
        const others = await servedTo(SECOND)

        await updateAiProfile(ctx(), light.id, { levels: [onCredits('smart')] })

        expect((await servedTo(CLIENT)).levels.map(level => level.id)).toEqual([RERUN_MODELS.smart])
        expect(await servedTo(SECOND)).toEqual(others)
    })

    // A client with a key of its own still runs the organization's own model the credits cannot pay for.
    it('keep a model waiting for a key when they are saved from the page, which does not show it', async () => {
        open({ model_catalog: [KIMI] }, [workspaceRow(CLIENT, sealed(CLIENT_KEY))])
        const [standard] = await listAiProfiles(ctx())
        expect(standard.levels.map(level => level.id)).not.toContain('kimi')

        await updateAiProfile(ctx(), standard.id, { levels: [onCredits('fast')] })

        expect((await requireAiProfile(ctx(), standard.id)).levels.map(level => level.id)).toEqual([RERUN_MODELS.fast])
        expect((await servedTo(CLIENT)).levels.map(level => [level.id, level.paidBy])).toEqual([
            [RERUN_MODELS.fast, CLIENT_KEY],
            ['kimi', CLIENT_KEY],
        ])
    })
})

describe('a client given a profile', () => {
    it('leaves its own models, cap and key for it, and keeps its access', async () => {
        const features = { vault: false }
        open({ model_monthly_cap_micros: 50_000_000 }, [workspaceRow(CLIENT, { ...sealed(CLIENT_KEY), organization_settings: { features, models: OWN_MODELS } })])
        const light = await createAiProfile(ctx(), { name: 'Light', levels: [onCredits('fast')] })

        expect(await assignAiProfile(ctx(), light.id, [CLIENT])).toMatchObject({ workspaceIds: [CLIENT] })

        expect(client(CLIENT)).toMatchObject({ ai_profile_id: light.id, organization_settings: { features }, model_key_sealed: null, model_key_hint: null })
        expect(await servedTo(CLIENT)).toMatchObject({ levels: [{ id: RERUN_MODELS.fast, paidBy: null }], capMicros: 50_000_000 })
    })

    it('is never one of another organization, nor on a profile of another', async () => {
        const [ours] = await listAiProfiles(ctx())
        const [theirs] = await listAiProfiles(rival())
        await expect(assignAiProfile(ctx(), ours.id, [CLIENT, RIVAL_WORKSPACE])).rejects.toMatchObject({ code: 'workspaceNotFound' })
        for (const attempt of [requireAiProfile(ctx(), theirs.id), updateAiProfile(ctx(), theirs.id, { name: 'Ours' }), deleteAiProfile(ctx(), theirs.id), assignAiProfile(ctx(), theirs.id, [CLIENT])]) await expect(attempt).rejects.toMatchObject({ code: 'aiProfileNotFound' })
        expect(client(CLIENT).ai_profile_id).toBeNull()
        expect(client(RIVAL_WORKSPACE).ai_profile_id).toBeNull()
    })
})

describe('the default', () => {
    it('moves without changing what a client runs today', async () => {
        const light = await createAiProfile(ctx(), { name: 'Light', levels: [onCredits('fast')] })
        const before = await servedTo(CLIENT)

        await expect(updateAiProfile(ctx(), light.id, { isDefault: true })).resolves.toMatchObject({ isDefault: true, workspaceIds: [] })

        expect(await servedTo(CLIENT)).toEqual(before)
        world.rows('workspaces').push(workspaceRow(THIRD))
        expect((await servedTo(THIRD)).levels.map(level => level.id)).toEqual([RERUN_MODELS.fast])
    })
})

describe('a profile', () => {
    it('is deleted only once no client is on it, custom ones included, and never while it is the default', async () => {
        const light = await createAiProfile(ctx(), { name: 'Light', levels: [onCredits('fast')] })
        await assignAiProfile(ctx(), light.id, [CLIENT])
        client(CLIENT).organization_settings = { models: { allowed: [RERUN_MODELS.fast], defaultModel: null, monthlyCapUsd: null } }
        await expect(deleteAiProfile(ctx(), light.id)).rejects.toMatchObject({ code: 'aiProfileInUse' })

        const [standard] = await listAiProfiles(ctx())
        await assignAiProfile(ctx(), standard.id, [CLIENT])
        await expect(deleteAiProfile(ctx(), standard.id)).rejects.toMatchObject({ code: 'aiProfileDefault' })
        await deleteAiProfile(ctx(), light.id)
        expect(await listAiProfiles(ctx())).toHaveLength(1)
    })

    it('has a name of its own', async () => {
        await createAiProfile(ctx(), { name: 'Light', levels: [onCredits('fast')] })
        await expect(createAiProfile(ctx(), { name: 'Light ', levels: [onCredits('fast')] })).rejects.toMatchObject({ code: 'aiProfileNameTaken' })
    })

    it('is read by a member, and written by an owner of an active organization alone', async () => {
        const [standard] = await listAiProfiles(member())
        const writes = [() => createAiProfile(member(), { name: 'New', levels: [onCredits('fast')] }), () => updateAiProfile(member(), standard.id, { name: 'New' }), () => assignAiProfile(member(), standard.id, [CLIENT]), () => deleteAiProfile(member(), standard.id)]
        for (const write of writes) await expect(write()).rejects.toMatchObject({ code: 'organizationOwnerOnly' })

        columns().status = 'suspended'
        await expect(updateAiProfile(ctx(), standard.id, { name: 'New' })).rejects.toMatchObject({ code: 'organizationSuspended' })
    })
})

describe('what the page shows', () => {
    it('lists the clients on models or a key of their own apart from the profiles', async () => {
        open({ model_monthly_cap_micros: 12_500_000 }, [workspaceRow(CLIENT), workspaceRow(SECOND, { name: 'Globex', ...sealed(CLIENT_KEY), model_key_error: 'refused' }), workspaceRow(THIRD, { name: 'Initech', organization_settings: { models: OWN_MODELS } })])

        const page = await loadAiModelsPage(ctx())

        expect(page.profiles[0].workspaceIds).toEqual([CLIENT])
        expect(page.monthlyCapUsd).toBe(12.5)
        expect(page.customClients).toEqual([
            { id: SECOND, name: 'Globex', allowed: null, ownKey: true, keyError: 'refused' },
            { id: THIRD, name: 'Initech', allowed: 2, ownKey: false, keyError: null },
        ])
        expect(JSON.stringify(page)).not.toContain(client(SECOND).model_key_sealed)
    })
})
