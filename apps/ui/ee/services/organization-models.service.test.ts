import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ row: {} as Record<string, unknown>, updates: [] as Record<string, unknown>[], events: [] as { cost_micros: number }[], monthReads: 0 }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async () => ({ data: state.row, error: null }),
    selectMany: async () => ({ data: [], error: null }),
    selectAll: async () => {
        state.monthReads += 1
        return { data: state.events, error: null }
    },
}))

const { listOpenRouterModels, loadOrganizationModels, organizationModelKeySealer, saveOrganizationModels } = await import('./organization-models.service')

const supabase = {
    from: () => ({
        update: (values: Record<string, unknown>) => {
            state.updates.push(values)
            Object.assign(state.row, values)
            return { eq: async () => ({ error: null }) }
        },
    }),
}

const ctx = (role: 'owner' | 'admin' = 'owner') => ({ organization: { id: 'org', status: 'active' }, role, userId: 'u', userEmail: null, supabase }) as unknown as Parameters<typeof saveOrganizationModels>[0]

beforeEach(() => {
    process.env.SUPABASE_SECRET_KEY ??= 'test-service-key'
    state.row = { model_source: 'rerun_credit', model_key_hint: null, model_key_error: null, model_tiers: null, model_catalog: null, model_monthly_cap_micros: null }
    state.updates = []
})

afterEach(() => vi.restoreAllMocks())

describe('saveOrganizationModels', () => {
    it('keeps a key OpenRouter accepts sealed, with its last 4 characters for the console', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: {} }))

        const models = await saveOrganizationModels(ctx(), { key: 'sk-or-v1-abcdefgh1234', source: 'own_key' })

        expect(models).toMatchObject({ source: 'own_key', keyHint: '1234' })
        const sealed = state.updates[0].model_key_sealed as string
        expect(sealed).not.toContain('sk-or')
        expect(organizationModelKeySealer.open(sealed)).toBe('sk-or-v1-abcdefgh1234')
    })

    it('refuses a key OpenRouter refuses, and writes nothing', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }))

        await expect(saveOrganizationModels(ctx(), { key: 'sk-or-v1-wrongwrong' })).rejects.toMatchObject({ code: 'organizationModelKeyRefused' })
        expect(state.updates).toEqual([])
    })

    it('needs a key before the key pays, and an owner to change anything', async () => {
        await expect(saveOrganizationModels(ctx(), { source: 'own_key' })).rejects.toMatchObject({ code: 'organizationModelKeyMissing' })
        await expect(saveOrganizationModels(ctx('admin'), { monthlyCapUsd: 10 })).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
    })

    it('puts the organization back on its credit when the key goes', async () => {
        state.row = { ...state.row, model_source: 'own_key', model_key_hint: '1234', model_key_sealed: 'x' }

        const models = await saveOrganizationModels(ctx(), { key: null })

        expect(models).toMatchObject({ source: 'rerun_credit', keyHint: null })
    })

    it('stores the cap in micro-dollars and reads it back in dollars', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x' }] }))

        await saveOrganizationModels(ctx(), { monthlyCapUsd: 12.5, tiers: { smart: 'openai/gpt-x', fast: null } })

        expect(state.updates[0]).toMatchObject({ model_monthly_cap_micros: 12_500_000, model_tiers: { smart: 'openai/gpt-x' } })
        expect(await loadOrganizationModels(ctx())).toMatchObject({ monthlyCapUsd: 12.5, tiers: { smart: 'openai/gpt-x' } })
    })
})

describe('the model behind a level', () => {
    const listed = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x' }, { id: 'meta/llama:free' }], total_count: 2 }))

    it('is refused when OpenRouter does not list it, and nothing is written', async () => {
        listed()

        await expect(saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-y' } })).rejects.toMatchObject({ code: 'organizationModelUnknown', params: { model: 'openai/gpt-y' } })
        expect(state.updates).toEqual([])
    })

    it('passes with a suffix that only routes it, and when it did not change', async () => {
        const fetchMock = listed()
        await saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-x:nitro', fast: 'meta/llama:free' } })
        expect(state.updates).toHaveLength(1)

        fetchMock.mockClear()
        await saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-x:nitro', fast: 'meta/llama:free' } })
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('is saved as typed when OpenRouter does not answer', async () => {
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'))

        await saveOrganizationModels(ctx(), { tiers: { smart: 'openai/gpt-y' } })

        expect(state.updates[0]).toMatchObject({ model_tiers: { smart: 'openai/gpt-y' } })
    })
})

describe('the catalogue', () => {
    const listed = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x' }, { id: 'moonshotai/kimi-k2' }], total_count: 2 }))
    const kimi = { id: 'kimi', name: 'Kimi', description: 'Long context', model: 'moonshotai/kimi-k2', contextLength: 262_144, tier: null }

    // An organization that never saved a catalogue sees its three tiers, as `model_tiers` sets them.
    it('starts from the three tiers of an organization that never saved one', async () => {
        state.row.model_tiers = { smart: 'openai/gpt-x' }

        const { catalog } = await loadOrganizationModels(ctx())

        expect(catalog.map(entry => entry.id)).toEqual(['rerun-fast', 'rerun-max', 'rerun-smart'])
        expect(catalog[2]).toMatchObject({ tier: 'smart', model: 'openai/gpt-x' })
    })

    it('keeps its own models after the tiers, and mirrors the tiers for an older hub', async () => {
        listed()

        const models = await saveOrganizationModels(ctx(), { catalog: [kimi, { id: 'rerun-smart', name: 'Deep', description: null, model: 'openai/gpt-x', contextLength: 400_000, tier: 'smart' }] })

        expect(models.catalog.map(entry => entry.id)).toEqual(['rerun-fast', 'rerun-max', 'rerun-smart', 'kimi'])
        expect(models.catalog[2]).toMatchObject({ name: 'Deep', model: 'openai/gpt-x' })
        expect(state.updates[0]).toMatchObject({ model_tiers: { smart: 'openai/gpt-x' } })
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
        expect(state.updates).toEqual([])
    })
})

describe('listOpenRouterModels', () => {
    it("reads OpenRouter's list once an hour, prices per million tokens", async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x', name: 'OpenAI: GPT X', context_length: 400_000, pricing: { prompt: '0.00000125', completion: '0.00001' } }] }))

        const models = await listOpenRouterModels(1_000)
        await listOpenRouterModels(1_000 + 30 * 60_000)

        expect(models).toEqual([{ id: 'openai/gpt-x', name: 'OpenAI: GPT X', contextLength: 400_000, inputUsdPerMillion: 1.25, outputUsdPerMillion: 10 }])
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})
