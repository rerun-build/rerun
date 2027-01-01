import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

import type { MemoryRow } from '@/ee/test/memory-database'
import { ADMIN, NORDLYS, organizationContext, organizationRow, organizationWorld, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const { loadOrganizationModels, saveOrganizationModels } = await import('./organization-models.service')
const { organizationModelKeySealer } = await import('./organization-model-keys.service')

process.env.SUPABASE_SECRET_KEY ??= 'test-service-key'

let world: OrganizationWorld
const ctx = (role: 'owner' | 'admin' = 'owner') => organizationContext(world, role === 'owner' ? {} : { role, userId: ADMIN })
// What a hub of the version before, still running beside this one, reads.
const columns = () => world.rows('organizations').find(row => row.id === NORDLYS)!

function open(overrides: MemoryRow = {}) {
    world = withServiceRole(organizationWorld({ organizations: [organizationRow(overrides)] }))
}

beforeEach(() => open())

afterEach(() => vi.restoreAllMocks())

describe('saveOrganizationModels', () => {
    it('keeps a key OpenRouter accepts sealed, with its last 4 characters for the console', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: {} }))

        const models = await saveOrganizationModels(ctx(), { key: 'sk-or-v1-abcdefgh1234', source: 'own_key' })

        expect(models).toMatchObject({ source: 'own_key', keyHint: '1234' })
        const sealed = columns().model_key_sealed as string
        expect(sealed).not.toContain('sk-or')
        expect(organizationModelKeySealer.open(sealed)).toBe('sk-or-v1-abcdefgh1234')
    })

    it('refuses a key OpenRouter refuses, and writes nothing', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }))

        await expect(saveOrganizationModels(ctx(), { key: 'sk-or-v1-wrongwrong' })).rejects.toMatchObject({ code: 'organizationModelKeyRefused' })
        expect(world.rows('organization_model_keys')).toEqual([])
        expect(columns().model_key_sealed).toBeNull()
    })

    it('needs a key before the key pays, and an owner to change anything', async () => {
        await expect(saveOrganizationModels(ctx(), { source: 'own_key' })).rejects.toMatchObject({ code: 'organizationModelKeyMissing' })
        await expect(saveOrganizationModels(ctx('admin'), { monthlyCapUsd: 10 })).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
    })

    it('puts the organization back on its credit when the key goes', async () => {
        open({ model_source: 'own_key', model_key_hint: '1234', model_key_sealed: organizationModelKeySealer.seal('sk-or-v1-abcdefgh1234') })

        const models = await saveOrganizationModels(ctx(), { key: null })

        expect(models).toMatchObject({ source: 'rerun_credit', keyHint: null })
        expect(world.rows('organization_model_keys')).toEqual([])
        expect(columns()).toMatchObject({ model_source: 'rerun_credit', model_key_sealed: null, model_key_hint: null })
    })

    it('stores the cap in micro-dollars and reads it back in dollars', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x' }] }))

        await saveOrganizationModels(ctx(), { monthlyCapUsd: 12.5, tiers: { smart: 'openai/gpt-x', fast: null } })

        expect(columns()).toMatchObject({ model_monthly_cap_micros: 12_500_000, model_tiers: { smart: 'openai/gpt-x' } })
        expect(await loadOrganizationModels(ctx())).toMatchObject({ monthlyCapUsd: 12.5, tiers: { smart: 'openai/gpt-x' } })
    })
})

describe('the model behind a level', () => {
    const listed = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x' }, { id: 'meta/llama:free' }], total_count: 2 }))

    it('is refused when OpenRouter does not list it, and nothing is written', async () => {
        listed()

        await expect(saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-y' } })).rejects.toMatchObject({ code: 'organizationModelUnknown', params: { model: 'openai/gpt-y' } })
        expect(columns().model_tiers).toEqual({})
    })

    it('passes with a suffix that only routes it, and when it did not change', async () => {
        const fetchMock = listed()
        await saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-x:nitro', fast: 'meta/llama:free' } })
        expect(columns().model_tiers).toEqual({ smart: 'openai/gpt-x:nitro', fast: 'meta/llama:free' })

        fetchMock.mockClear()
        await saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-x:nitro', fast: 'meta/llama:free' } })
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('is saved as typed when OpenRouter does not answer', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'))

        await saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-y' } })

        expect(columns()).toMatchObject({ model_tiers: { smart: 'openai/gpt-y' } })
    })
})

describe('the catalogue', () => {
    const listed = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x' }, { id: 'moonshotai/kimi-k2' }], total_count: 2 }))
    const kimi = { id: 'kimi', name: 'Kimi', description: 'Long context', model: 'moonshotai/kimi-k2', contextLength: 262_144, tier: null }

    // An organization that never saved a catalogue sees its three tiers, as `model_tiers` sets them.
    it('starts from the three tiers of an organization that never saved one', async () => {
        open({ model_tiers: { smart: 'openai/gpt-x' } })

        const { catalog } = await loadOrganizationModels(ctx())

        expect(catalog.map(entry => entry.id)).toEqual(['rerun-fast', 'rerun-max', 'rerun-smart'])
        expect(catalog[2]).toMatchObject({ tier: 'smart', model: 'openai/gpt-x' })
    })

    it('keeps its own models after the tiers, and mirrors the tiers for an older hub', async () => {
        listed()

        const models = await saveOrganizationModels(ctx(), { catalog: [kimi, { id: 'rerun-smart', name: 'Deep', description: null, model: 'openai/gpt-x', contextLength: 400_000, tier: 'smart' }] })

        expect(models.catalog.map(entry => entry.id)).toEqual(['rerun-fast', 'rerun-max', 'rerun-smart', 'kimi'])
        expect(models.catalog[2]).toMatchObject({ name: 'Deep', model: 'openai/gpt-x' })
        expect(columns()).toMatchObject({ model_tiers: { smart: 'openai/gpt-x' } })
    })

    it('never loses a tier, whatever is sent', async () => {
        listed()

        const models = await saveOrganizationModels(ctx(), { catalog: [kimi] })

        expect(models.catalog.filter(entry => entry.tier).map(entry => entry.id)).toEqual(['rerun-fast', 'rerun-max', 'rerun-smart'])
    })

    // What `PATCH /models` documents: an id, a name, a description and a model. The window is OpenRouter's.
    it("takes an entry without its tier or window, and reads the window off OpenRouter's list", async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'moonshotai/kimi-k2', context_length: 262_144 }], total_count: 1 }))

        const models = await saveOrganizationModels(ctx(), { catalog: [{ id: 'kimi', name: 'Kimi', description: null, model: 'moonshotai/kimi-k2:nitro' }, { id: 'rerun-fast', name: 'Quick', description: null, model: null }] })

        expect(models.catalog.find(entry => entry.id === 'kimi')).toMatchObject({ tier: null, contextLength: 262_144 })
        expect(models.catalog[0]).toMatchObject({ tier: 'fast', name: 'Quick' })
    })

    it('never keeps a window a client made up', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'moonshotai/kimi-k2', context_length: 262_144 }], total_count: 1 }))

        const models = await saveOrganizationModels(ctx(), { catalog: [{ ...kimi, contextLength: 9 }] })

        expect(models.catalog.find(entry => entry.id === 'kimi')?.contextLength).toBe(262_144)
    })

    it('refuses a model OpenRouter does not list', async () => {
        listed()

        await expect(saveOrganizationModels(ctx(), { catalog: [{ ...kimi, model: 'moonshotai/kimi-k9' }] })).rejects.toMatchObject({ code: 'organizationModelUnknown' })
        expect(columns().model_catalog).toBeNull()
    })
})

// An older client of the API, once the console has profiles: it still reads and writes the default one.
describe('an organization on AI profiles', () => {
    const [main, other] = ['main', 'other'].map(name => ({ id: `key-${name}`, organization_id: NORDLYS, name, key_sealed: organizationModelKeySealer.seal(`sk-or-v1-${name}`), key_hint: name.slice(-4), key_error: null, created_at: `2026-12-0${name === 'main' ? 1 : 2}T00:00:00.000Z` }))
    const level = (id: string, keyId: string | null, model: string | null = null) => ({ id, name: null, description: null, model, contextLength: null, tier: id === 'rerun-fast' ? 'fast' : id === 'rerun-smart' ? 'smart' : null, keyId })
    const profile = (id: string, isDefault: boolean, levels: ReturnType<typeof level>[]) => ({ id, organization_id: NORDLYS, name: id, is_default: isDefault, levels, created_at: '2026-12-01T00:00:00.000Z' })
    const levelsOf = (id: string) => world.rows('organization_ai_profiles').find(row => row.id === id)!.levels as ReturnType<typeof level>[]

    function openWith(...profiles: ReturnType<typeof profile>[]) {
        world = withServiceRole(organizationWorld({ organizations: [organizationRow()], organization_model_keys: [main, other].map(key => ({ ...key })), organization_ai_profiles: profiles }))
    }

    it('reads its source as the credits as soon as one level of the default is on them', async () => {
        openWith(profile('standard', true, [level('rerun-fast', null), level('kimi', 'key-other', 'moonshotai/kimi-k2')]))
        expect(await loadOrganizationModels(ctx())).toMatchObject({ source: 'rerun_credit', keyHint: 'ther' })

        openWith(profile('standard', true, [level('kimi', 'key-other', 'moonshotai/kimi-k2')]))
        expect(await loadOrganizationModels(ctx())).toMatchObject({ source: 'own_key', keyHint: 'ther' })
    })

    it('keeps what pays for each level when its models change', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x' }], total_count: 1 }))
        openWith(profile('standard', true, [level('rerun-fast', null), level('rerun-smart', 'key-other')]), profile('premium', false, [level('rerun-smart', 'key-main')]))

        await saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-x' } })

        expect(levelsOf('standard')).toMatchObject([{ id: 'rerun-fast', keyId: null }, { id: 'rerun-smart', keyId: 'key-other', model: 'openai/gpt-x' }])
        expect(levelsOf('premium')).toMatchObject([{ id: 'rerun-smart', keyId: 'key-main', model: null }])
    })

    it('never removes a key another profile spends', async () => {
        openWith(profile('standard', true, [level('rerun-fast', 'key-main')]), profile('premium', false, [level('rerun-smart', 'key-main')]))

        await expect(saveOrganizationModels(ctx(), { key: null })).rejects.toMatchObject({ code: 'organizationModelKeyInUse' })

        expect(world.rows('organization_model_keys')).toHaveLength(2)
        expect(levelsOf('standard')[0].keyId).toBe('key-main')
    })
})
