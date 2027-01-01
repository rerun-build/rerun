import { DEFAULT_WORKSPACE_SETTINGS, RERUN_LEVELS, RERUN_MODELS, type AiLevel } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase } from '@/test/supabase-fake'

const state = vi.hoisted(() => ({
    workspace: {} as Record<string, unknown>,
    organization: {} as Record<string, unknown>,
    // None while the organization never opened its AI profiles: its own columns say what its clients run.
    profiles: [] as { id: string; is_default: boolean; levels: unknown }[],
    keys: [] as { id: string; name: string; key_sealed: string; key_hint: string; key_error: string | null; created_at: string }[],
    profilesFail: false,
    events: [] as { cost_micros: number }[],
    monthReads: 0,
    updates: [] as Record<string, unknown>[],
    boxDefault: null as { connectionId: string; model: string } | null,
    setDefault: vi.fn(),
    engine: { conn: {} } as { conn: object } | null,
    listFails: false,
    credits: true,
}))

const createServiceRoleClient = vi.hoisted(() => vi.fn((): unknown => ({})))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient }))
vi.mock('@/supabase/supabase-helpers', () => ({
    selectMaybeSingle: async (_client: unknown, table: string, _columns: unknown, filters: { id?: string; is_default?: true }) => {
        if (table === 'organization_ai_profiles') return state.profilesFail ? { data: null, error: { message: 'db down' } } : { data: state.profiles.find(profile => (filters.is_default ? profile.is_default : profile.id === filters.id)) ?? null, error: null }
        return { data: table === 'workspaces' ? state.workspace : state.organization, error: null }
    },
    selectAll: async (_client: unknown, table: string) => {
        if (table === 'organization_model_keys') return { data: state.keys, error: null }
        state.monthReads += 1
        return { data: state.events, error: null }
    },
}))
vi.mock('@/lib/workspace/features.server', () => ({ workspaceFeaturesOf: async () => ({ ...DEFAULT_WORKSPACE_SETTINGS.features, credits: state.credits }) }))
vi.mock('./organization-context.service', () => ({ requireOrganizationWorkspace: vi.fn(async () => ({})) }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: async () => state.engine }))
vi.mock('@/lib/engine/client', () => ({
    listConnections: async () => {
        if (state.listFails) throw new Error('engine unreachable')
        return { connections: [], default: state.boxDefault }
    },
    setBoxDefault: state.setDefault,
}))

const { addWorkspaceKeySpend, applyWorkspaceDefaultModel, assertModelOffered, checkWorkspaceModelSettings, includedModelsClosed, loadWorkspaceModels, markModelKey, runsOnOrganizationKey, saveWorkspaceModels, withOrganizationCatalog, workspaceKeySpentThisMonth, workspaceModelPlanOf } = await import('./organization-workspace-models.service')
const { organizationModelKeySealer } = await import('./organization-model-keys.service')
const { keyOfLevel } = await import('@/ee/lib/llm/workspace-model-route')

const KIMI = { id: 'kimi', name: 'Kimi', description: null, model: 'moonshotai/kimi-k2', contextLength: 262_144, tier: null }
const [FAST, , SMART] = RERUN_LEVELS
const kimiOn = (keyId: string): AiLevel => ({ ...KIMI, keyId })
const keyRow = (id: string, error: string | null = null) => ({ id, name: id, key_sealed: organizationModelKeySealer.seal(`sk-or-${id}`), key_hint: id.slice(-4), key_error: error, created_at: '2026-12-01T00:00:00.000Z' })
// What each level of a client runs on and what pays for it: a key by its holder, or the credits.
const payersOf = async () => {
    const plan = (await workspaceModelPlanOf(1))!
    return Object.fromEntries(
        plan.catalog.map(level => {
            const owner = keyOfLevel(plan, level)?.owner
            return [level.id, !owner ? 'credits' : owner.holder === 'workspace' ? 'its own key' : (owner.keyId ?? 'the key of the columns')]
        }),
    )
}

const supabase = {
    from: () => ({
        update: (values: Record<string, unknown>) => {
            state.updates.push(values)
            Object.assign(state.workspace, values)
            const chain = { eq: () => chain, then: (resolve: (value: { error: null }) => void) => resolve({ error: null }) }
            return chain
        },
    }),
}
const ctx = (role: 'owner' | 'admin' = 'owner') => ({ organization: { id: 'org', status: 'active' }, role, supabase }) as unknown as Parameters<typeof saveWorkspaceModels>[0]

beforeEach(() => {
    process.env.SUPABASE_SECRET_KEY ??= 'test-service-key'
    state.workspace = { organization_id: 'org', organization_settings: null, ai_profile_id: null, model_key_sealed: null, model_key_hint: null, model_key_error: null }
    state.organization = { model_source: 'own_key', model_key_sealed: organizationModelKeySealer.seal('sk-or-agency-key'), model_key_error: null, model_catalog: [KIMI], model_tiers: null, model_monthly_cap_micros: 50_000_000 }
    state.profiles = []
    state.keys = []
    state.profilesFail = false
    state.updates = []
    state.boxDefault = null
    state.setDefault.mockClear()
    state.engine = { conn: {} }
    state.listFails = false
    state.credits = true
})

describe('includedModelsClosed', () => {
    it('leaves them open while the workspace has its credits', async () => {
        state.organization.model_source = 'rerun_credit'

        expect(await includedModelsClosed(1)).toBe(false)
    })

    it('closes them with the credits', async () => {
        state.credits = false
        state.organization.model_source = 'rerun_credit'

        expect(await includedModelsClosed(1)).toBe(true)
    })

    it('leaves them open when a key of the organization pays for them', async () => {
        state.credits = false

        expect(await includedModelsClosed(1)).toBe(false)
    })
})

describe('workspaceModelPlanOf', () => {
    it('follows the organization: its whole catalogue, its key and its cap', async () => {
        const plan = await workspaceModelPlanOf(1)

        expect(plan?.catalog.map(entry => entry.id)).toEqual(['rerun-fast', 'rerun-max', 'rerun-smart', 'kimi'])
        expect(plan && Object.values(plan.keys).map(key => key.owner)).toEqual([{ holder: 'organization', organizationId: 'org', keyId: null }])
        expect(new Set(Object.values(await payersOf()))).toEqual(new Set(['the key of the columns']))
        expect(plan?.capMicros).toBe(50_000_000)
    })

    it('runs on the key of the workspace before the one of the organization', async () => {
        state.workspace.model_key_sealed = organizationModelKeySealer.seal('sk-or-client-key')

        expect(Object.values((await workspaceModelPlanOf(1))!.keys).map(key => key.owner)).toEqual([{ holder: 'workspace', workspaceId: 1 }])
        expect(await payersOf()).toEqual({ 'rerun-fast': 'its own key', 'rerun-max': 'its own key', 'rerun-smart': 'its own key', kimi: 'its own key' })
    })

    // The organization's own models need a key: on the credit, the three tiers alone.
    it('offers the three tiers alone on the credit', async () => {
        state.organization.model_source = 'rerun_credit'

        expect((await workspaceModelPlanOf(1))?.catalog.map(entry => entry.id)).toEqual(['rerun-fast', 'rerun-max', 'rerun-smart'])
    })

    it('takes the cap of the workspace over the one of the organization, and no cap as a cap', async () => {
        state.workspace.organization_settings = { models: { allowed: null, defaultModel: null, monthlyCapUsd: null } }

        expect((await workspaceModelPlanOf(1))?.capMicros).toBeNull()
    })

    it('has none for a workspace no organization runs', async () => {
        state.workspace.organization_id = null

        expect(await workspaceModelPlanOf(1)).toBeNull()
    })
})

describe('a client on an AI profile', () => {
    beforeEach(() => {
        state.keys = [keyRow('main'), keyRow('second')]
        state.profiles = [
            { id: 'standard', is_default: true, levels: [FAST, kimiOn('main')] },
            { id: 'premium', is_default: false, levels: [{ ...SMART, keyId: 'second', model: 'openai/gpt-x' }] },
        ]
    })

    it('runs the levels of its profile, the default one without, each on what the level says', async () => {
        expect(await payersOf()).toEqual({ 'rerun-fast': 'credits', kimi: 'main' })

        state.workspace.ai_profile_id = 'premium'
        expect(await payersOf()).toEqual({ 'rerun-smart': 'second' })
    })

    it('keeps its own models, cap and key over the profile', async () => {
        state.workspace.organization_settings = { models: { allowed: ['kimi'], defaultModel: 'kimi', monthlyCapUsd: 5 } }
        expect(await workspaceModelPlanOf(1)).toMatchObject({ settings: { allowed: ['kimi'] }, capMicros: 5_000_000 })

        state.workspace.model_key_sealed = organizationModelKeySealer.seal('sk-or-client-key')
        expect(await payersOf()).toEqual({ 'rerun-fast': 'its own key', kimi: 'its own key' })
    })

    it('is never served from the old columns because its profile could not be read', async () => {
        state.profilesFail = true
        vi.spyOn(console, 'error').mockImplementation(() => {})

        await expect(workspaceModelPlanOf(1)).rejects.toThrow('db down')
        await expect(runsOnOrganizationKey({ id: 1, organization_id: 'org' })).resolves.toBe(false)
    })

    it('is held to its credits as soon as they pay for one of its levels', async () => {
        expect(await runsOnOrganizationKey({ id: 1, organization_id: 'org' })).toBe(false)

        state.workspace.ai_profile_id = 'premium'
        expect(await runsOnOrganizationKey({ id: 1, organization_id: 'org' })).toBe(true)
    })

    it('keeps the levels on a key, and those alone, once its credits are closed', async () => {
        state.credits = false

        expect(await payersOf()).toEqual({ kimi: 'main' })
        expect(await includedModelsClosed(1)).toBe(false)
        expect(await runsOnOrganizationKey({ id: 1, organization_id: 'org' })).toBe(true)
    })

    it('sees which models of its picker a key pays for, only where the credits pay for others', async () => {
        const list = { connections: [{ id: 'rerun' }] } as unknown as Parameters<typeof withOrganizationCatalog>[0]
        const picker = async () => (await withOrganizationCatalog(list, 1)).connections[0].organizationCatalog?.map(({ id, onKey }) => [id, !!onKey])

        expect(await picker()).toEqual([
            ['rerun-fast', false],
            ['kimi', true],
        ])
        state.workspace.ai_profile_id = 'premium'
        expect(await picker()).toEqual([['rerun-smart', false]])
    })
})

describe('markModelKey', () => {
    it('writes the refusal on the key it is about, and on nothing else', async () => {
        const db = fakeSupabase(() => ({ data: null }))
        createServiceRoleClient.mockReturnValueOnce(db.client)

        await markModelKey({ holder: 'organization', organizationId: 'org', keyId: 'second' }, 'refused')

        expect(db.writes('organization_model_keys')).toMatchObject([{ method: 'update', payload: { key_error: 'refused' }, filters: [{ args: ['id', 'second'] }, { args: ['organization_id', 'org'] }] }])
        expect(db.chains).toHaveLength(1)
    })
})

describe('saveWorkspaceModels', () => {
    it('keeps the key of the workspace sealed, with its last 4 characters', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: {} }))

        const models = await saveWorkspaceModels(ctx(), 1, { key: 'sk-or-v1-client5678' })

        expect(models.keyHint).toBe('5678')
        expect(organizationModelKeySealer.open(state.updates[0].model_key_sealed as string)).toBe('sk-or-v1-client5678')
    })

    it('keeps its access when its models change, and stores every model as null', async () => {
        const features = { vault: false }
        state.workspace.organization_settings = { features }

        await saveWorkspaceModels(ctx(), 1, { settings: { allowed: ['rerun-fast', 'rerun-max', 'rerun-smart', 'kimi'], defaultModel: 'kimi', monthlyCapUsd: 1 } })

        expect(state.updates[0].organization_settings).toEqual({ features, models: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: 1 } })
    })

    it('drops a default the workspace is not allowed, and refuses a workspace with no model', async () => {
        await saveWorkspaceModels(ctx(), 1, { settings: { allowed: [RERUN_MODELS.fast], defaultModel: 'kimi', monthlyCapUsd: null } })
        expect(state.updates[0].organization_settings).toEqual({ models: { allowed: [RERUN_MODELS.fast], defaultModel: null, monthlyCapUsd: null } })

        await expect(saveWorkspaceModels(ctx(), 1, { settings: { allowed: ['gone'], defaultModel: null, monthlyCapUsd: null } })).rejects.toMatchObject({ code: 'workspaceModelsNoneAllowed' })
    })

    it("sets the default on the machine while its default is a Rerun one, never over a client's own provider", async () => {
        await saveWorkspaceModels(ctx(), 1, { settings: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } })
        expect(state.setDefault).toHaveBeenCalledWith({}, { connectionId: 'rerun', model: 'kimi' })

        state.setDefault.mockClear()
        state.workspace.organization_settings = null
        state.boxDefault = { connectionId: 'cnx-claude', model: 'claude-opus' }
        await saveWorkspaceModels(ctx(), 1, { settings: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } })
        expect(state.setDefault).not.toHaveBeenCalled()
    })

    // The console must never say "Default" of a model the machine does not run.
    it('saves nothing when the machine does not take the default, and leaves it alone when the default stays', async () => {
        state.listFails = true
        await expect(saveWorkspaceModels(ctx(), 1, { settings: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } })).rejects.toMatchObject({ code: 'workspaceMachineNotAnswering' })
        expect(state.updates).toEqual([])

        state.workspace.organization_settings = { models: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } }
        await saveWorkspaceModels(ctx(), 1, { settings: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: 5 } })
        expect(state.updates[0].organization_settings).toEqual({ models: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: 5 } })
    })

    it('saves the default of a workspace with no machine yet, without asking one', async () => {
        state.engine = null
        await saveWorkspaceModels(ctx(), 1, { settings: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } })
        expect(state.updates[0].organization_settings).toEqual({ models: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } })
        expect(state.setDefault).not.toHaveBeenCalled()
    })

    it('is for owners', async () => {
        await expect(saveWorkspaceModels(ctx('admin'), 1, { settings: null })).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
    })
})

describe('applyWorkspaceDefaultModel', () => {
    it('sets the default of a machine just claimed, for a workspace with models of its own', async () => {
        state.workspace.organization_settings = { models: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } }
        await applyWorkspaceDefaultModel(1)
        expect(state.setDefault).toHaveBeenCalledWith({}, { connectionId: 'rerun', model: 'kimi' })
    })

    it('leaves a workspace that follows its organization alone, and never throws', async () => {
        await applyWorkspaceDefaultModel(1)
        expect(state.setDefault).not.toHaveBeenCalled()

        state.workspace.organization_settings = { models: { allowed: null, defaultModel: 'kimi', monthlyCapUsd: null } }
        state.listFails = true
        await expect(applyWorkspaceDefaultModel(1)).resolves.toBeUndefined()
    })
})

describe('checkWorkspaceModelSettings', () => {
    it('checks the models of a workspace to be created against the catalogue, owners only', async () => {
        await expect(checkWorkspaceModelSettings(ctx(), { allowed: ['kimi', 'gone'], defaultModel: null, monthlyCapUsd: 2 })).resolves.toEqual({ allowed: ['kimi'], defaultModel: null, monthlyCapUsd: 2 })
        await expect(checkWorkspaceModelSettings(ctx(), { allowed: ['gone'], defaultModel: null, monthlyCapUsd: null })).rejects.toMatchObject({ code: 'workspaceModelsNoneAllowed' })
        await expect(checkWorkspaceModelSettings(ctx('admin'), { allowed: null, defaultModel: null, monthlyCapUsd: null })).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
    })
})

describe('loadWorkspaceModels', () => {
    it('says what the workspace spent on a key this month, and that its cap holds it', async () => {
        state.events = [{ cost_micros: 1_500_000 }]

        expect(await loadWorkspaceModels(ctx(), 42)).toMatchObject({ settings: null, spentThisMonthUsd: 1.5, defaultCapUsd: 50, onKey: true })
    })
})

describe('assertModelOffered', () => {
    it('refuses a pin on a Rerun model the workspace is not allowed, and lets any other through', async () => {
        state.workspace.organization_settings = { models: { allowed: [RERUN_MODELS.balanced], defaultModel: null, monthlyCapUsd: null } }

        await expect(assertModelOffered(1, { connectionId: 'rerun', model: 'kimi' })).rejects.toMatchObject({ code: 'modelNotAllowed' })
        await expect(assertModelOffered(1, { connectionId: 'rerun', model: RERUN_MODELS.balanced })).resolves.toBeUndefined()
        await expect(assertModelOffered(1, { connectionId: 'cnx-claude', model: 'kimi' })).resolves.toBeUndefined()
    })
})

describe('workspaceKeySpentThisMonth', () => {
    it('reads the month once a minute, and adds what this hub settled in between', async () => {
        const now = new Date('2026-12-15T10:00:00Z')
        state.events = [{ cost_micros: 200 }, { cost_micros: 300 }]
        state.monthReads = 0
        expect(await workspaceKeySpentThisMonth(7, now)).toBe(500)
        addWorkspaceKeySpend(7, 50)
        expect(await workspaceKeySpentThisMonth(7, new Date(now.getTime() + 30_000))).toBe(550)
        expect(state.monthReads).toBe(1)

        state.events = [{ cost_micros: 550 }]
        expect(await workspaceKeySpentThisMonth(7, new Date(now.getTime() + 61_000))).toBe(550)
        expect(state.monthReads).toBe(2)
    })

    it('starts again at nothing when the month turns', async () => {
        state.events = [{ cost_micros: 900 }]
        await workspaceKeySpentThisMonth(8, new Date('2026-12-31T23:59:50Z'))

        state.events = []
        expect(await workspaceKeySpentThisMonth(8, new Date('2027-01-01T00:00:05Z'))).toBe(0)
    })
})
