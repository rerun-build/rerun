import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RERUN_LEVELS, RERUN_MODELS, type AiLevel } from '@rerun/contracts'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { getWorkspaceBudgetByEngineKey } from '@/ee/services/rerunBudget.service'
import { workspaceModelPlanOf } from '@/ee/services/organization-workspace-models.service'
import { GET } from './rerun-models'
import type { WorkspaceModelPlan } from './workspace-model-route'

vi.mock('@/ee/services/rerunBudget.service', () => ({ getWorkspaceBudgetByEngineKey: vi.fn() }))
vi.mock('@/ee/services/organization-workspace-models.service', () => ({ workspaceModelPlanOf: vi.fn(async () => null) }))

type Budget = Awaited<ReturnType<typeof getWorkspaceBudgetByEngineKey>>

const request = (authorization = 'Bearer engine-key') => new Request('https://hub.test/api/llm/models', { headers: { authorization } })

describe('GET /api/llm/models', () => {
    beforeEach(() => {
        vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue({ workspaceId: 1 } as Budget)
    })

    it('names the model behind each alias', async () => {
        const res = await GET(request())
        expect(await res.json()).toEqual({
            models: {
                [RERUN_MODELS.fast]: RERUN_UPSTREAM_MODELS.fast,
                [RERUN_MODELS.balanced]: RERUN_UPSTREAM_MODELS.balanced,
                [RERUN_MODELS.smart]: RERUN_UPSTREAM_MODELS.smart,
            },
        })
    })

    it('refuses a caller that is not a box', async () => {
        vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue(null)
        expect((await GET(request())).status).toBe(401)
        expect((await GET(request(''))).status).toBe(401)
    })

    const onKey = (level: AiLevel): AiLevel => ({ ...level, keyId: 'agency' })
    const KEYS: WorkspaceModelPlan['keys'] = { agency: { sealed: 'k', error: null, owner: { holder: 'organization', organizationId: 'org', keyId: 'agency' } } }
    const CATALOG: AiLevel[] = [
        onKey(RERUN_LEVELS[0]),
        { ...onKey(RERUN_LEVELS[1]), model: 'openai/gpt-agency' },
        onKey(RERUN_LEVELS[2]),
        { id: 'kimi', name: 'Kimi', description: null, model: 'moonshotai/kimi-k2', contextLength: 262_144, tier: null, keyId: 'agency' },
        { id: 'glm', name: null, description: null, model: 'z-ai/glm-4.6', contextLength: null, tier: null, keyId: 'agency' },
    ]

    it("names the organization's model behind a tier it set, Rerun's behind the others", async () => {
        vi.mocked(workspaceModelPlanOf).mockResolvedValueOnce({ organizationId: 'org', catalog: CATALOG, settings: null, keys: KEYS, capMicros: null })
        const { models } = await (await GET(request())).json()
        expect(models[RERUN_MODELS.balanced]).toBe('openai/gpt-agency')
        expect(models[RERUN_MODELS.fast]).toBe(RERUN_UPSTREAM_MODELS.fast)
    })

    // The tiers stay for an engine that predates the catalogue; the catalogue only holds the allowed ones.
    it('hands the box the models of the catalogue its workspace is allowed, with their label and window', async () => {
        vi.mocked(workspaceModelPlanOf).mockResolvedValueOnce({ organizationId: 'org', catalog: CATALOG, settings: { allowed: [RERUN_MODELS.balanced, 'kimi'], defaultModel: null, monthlyCapUsd: null }, keys: KEYS, capMicros: null })
        const body = await (await GET(request())).json()
        expect(body.catalog).toEqual([{ id: 'kimi', label: 'Kimi', contextWindow: 262_144 }])
        expect(body.models).toMatchObject({ kimi: 'moonshotai/kimi-k2', [RERUN_MODELS.smart]: RERUN_UPSTREAM_MODELS.smart })
        expect(body.models.glm).toBeUndefined()
    })

    it('names behind a tier the profile left out the model of the nearest level, which is what the proxy runs', async () => {
        vi.mocked(workspaceModelPlanOf).mockResolvedValueOnce({ organizationId: 'org', catalog: [CATALOG[1]], settings: null, keys: KEYS, capMicros: null })
        const { models } = await (await GET(request())).json()
        expect(models).toEqual({ [RERUN_MODELS.fast]: 'openai/gpt-agency', [RERUN_MODELS.balanced]: 'openai/gpt-agency', [RERUN_MODELS.smart]: 'openai/gpt-agency' })
    })
})
