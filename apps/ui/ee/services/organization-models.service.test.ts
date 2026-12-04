import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ row: {} as Record<string, unknown>, updates: [] as Record<string, unknown>[], events: [] as { cost_micros: number }[], monthReads: 0 }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async () => ({ data: state.row, error: null }),
    selectAll: async () => {
        state.monthReads += 1
        return { data: state.events, error: null }
    },
}))

const { addOrganizationKeySpend, loadOrganizationModels, organizationKeySpentThisMonth, organizationModelKeySealer, saveOrganizationModels } = await import('./organization-models.service')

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
    state.row = { model_source: 'rerun_credit', model_key_hint: null, model_key_error: null, model_tiers: null, model_monthly_cap_micros: null }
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

describe('organizationKeySpentThisMonth', () => {
    it('reads the month once for calls a minute apart at most, adding what was spent in between', async () => {
        state.events = [{ cost_micros: 300 }, { cost_micros: 200 }]
        state.monthReads = 0
        const now = new Date('2026-12-04T10:00:00Z')

        expect(await organizationKeySpentThisMonth(7, now)).toBe(500)
        addOrganizationKeySpend(7, 50)
        expect(await organizationKeySpentThisMonth(7, new Date(now.getTime() + 30_000))).toBe(550)
        expect(state.monthReads).toBe(1)

        state.events = [...state.events, { cost_micros: 50 }]
        expect(await organizationKeySpentThisMonth(7, new Date(now.getTime() + 61_000))).toBe(550)
        expect(state.monthReads).toBe(2)
    })

    it('starts again from nothing when the month turns', async () => {
        state.events = [{ cost_micros: 900 }]
        await organizationKeySpentThisMonth(8, new Date('2026-12-31T23:59:50Z'))
        state.events = []

        expect(await organizationKeySpentThisMonth(8, new Date('2027-01-01T00:00:05Z'))).toBe(0)
    })
})
