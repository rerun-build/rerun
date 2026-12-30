import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeCatalog, PROMPT_CACHE_TTL_HEADER, RERUN_CATALOG_ENTRIES, RERUN_MODEL, RERUN_MODELS } from '@rerun/contracts'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { notifyBudgetExhausted } from '@/ee/services/budgetNotification.service'
import { getWorkspaceBudgetByEngineKey, hasRemainingBudget, recordOrganizationKeyUsage, recordRerunUsage } from '@/ee/services/rerunBudget.service'
import { markModelKey, workspaceKeySpentThisMonth, workspaceModelPlanOf } from '@/ee/services/organization-workspace-models.service'
import type { WorkspaceModelPlan } from './workspace-model-route'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { FIFTY_MB, OVERSIZED_CHUNK_BYTES, oversizedRequest } from '@/test/oversized-body'
import { POST } from './rerun-chat'
import { endlessBody, streamedRequest } from '@/test/endless-body'

vi.mock('next/server', () => ({ after: (fn: () => void) => fn() }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'global') }))
vi.mock('@/ee/services/budgetNotification.service', () => ({ notifyBudgetExhausted: vi.fn() }))
vi.mock('@/ee/services/rerunBudget.service', () => ({
    ensureCurrentPeriod: vi.fn(async (b: unknown) => b),
    getWorkspaceBudgetByEngineKey: vi.fn(),
    hasRemainingBudget: vi.fn(() => true),
    recordRerunUsage: vi.fn(),
    recordOrganizationKeyUsage: vi.fn(async () => {}),
    RERUN_CREDIT_PAUSED_ERROR: 'rerun_credit_paused',
}))
vi.mock('@/ee/services/organization-workspace-models.service', () => ({
    workspaceModelPlanOf: vi.fn(async () => null),
    openModelKey: (key: { sealed: string }) => key.sealed,
    workspaceKeySpentThisMonth: vi.fn(async () => 0),
    addWorkspaceKeySpend: vi.fn(),
    markModelKey: vi.fn(async () => {}),
}))

const originalMaxKey = process.env.RERUN_MAX_API_KEY
const originalOpenRouterKey = process.env.OPENROUTER_API_KEY

function request(model: string = RERUN_MODEL, extra: Record<string, unknown> = {}) {
    return new Request('https://hub.test/api/llm/chat/completions', {
        method: 'POST',
        headers: { authorization: 'Bearer engine-key', 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], ...extra }),
    })
}

describe('POST /api/llm/chat/completions', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
        vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue({ workspaceId: 1 } as Awaited<ReturnType<typeof getWorkspaceBudgetByEngineKey>>)
        process.env.OPENROUTER_API_KEY = 'internal-key'
        process.env.RERUN_MAX_API_KEY = 'max-key'
    })

    afterEach(() => {
        vi.unstubAllEnvs()
        if (originalMaxKey === undefined) delete process.env.RERUN_MAX_API_KEY
        else process.env.RERUN_MAX_API_KEY = originalMaxKey
        if (originalOpenRouterKey === undefined) delete process.env.OPENROUTER_API_KEY
        else process.env.OPENROUTER_API_KEY = originalOpenRouterKey
    })

    it('answers 413 to a box sending a body that never ends, and stops reading it', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch')
        const body = endlessBody(1024 * 1024)

        const response = await POST(streamedRequest('https://hub.test/api/llm/chat/completions', body.stream, { authorization: 'Bearer engine-key', 'content-type': 'application/json' }))

        expect(response.status).toBe(413)
        expect(body.pulled()).toBeLessThanOrEqual(52 * 1024 * 1024)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('still takes a request carrying a 5 MB image inline', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [] }))
        const image = `data:image/png;base64,${'A'.repeat(7_000_000)}`

        const response = await POST(request(RERUN_MODEL, { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: image } }] }] }))

        expect(response.status).toBe(200)
        expect(String(fetchMock.mock.calls[0]?.[1]?.body)).toContain(image)
    })

    it('reads no body before the engine key is known', async () => {
        vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue(null)
        const { request, pulled } = oversizedRequest('https://hub.test/api/llm/chat/completions', FIFTY_MB, { authorization: 'Bearer unknown' })
        expect((await POST(request)).status).toBe(401)
        expect(pulled()).toBeLessThanOrEqual(OVERSIZED_CHUNK_BYTES)
    })

    it('refuses with 402 and calls no model while the workspace credit is paused', async () => {
        vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue({ workspaceId: 1, paused: true } as Awaited<ReturnType<typeof getWorkspaceBudgetByEngineKey>>)
        const fetchMock = vi.spyOn(globalThis, 'fetch')

        const response = await POST(request())

        expect(response.status).toBe(402)
        expect(await response.json()).toEqual({ error: 'rerun_credit_paused' })
        expect(fetchMock).not.toHaveBeenCalled()
        expect(notifyBudgetExhausted).not.toHaveBeenCalled()
    })

    it('refuses a credit the organization closed as a spent one, and tells nobody it ran out', async () => {
        vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue({ workspaceId: 1, closed: true } as Awaited<ReturnType<typeof getWorkspaceBudgetByEngineKey>>)
        const fetchMock = vi.spyOn(globalThis, 'fetch')

        const response = await POST(request())

        expect(response.status).toBe(402)
        expect(await response.json()).toEqual({ error: 'rerun_budget_exhausted' })
        expect(fetchMock).not.toHaveBeenCalled()
        expect(notifyBudgetExhausted).not.toHaveBeenCalled()
    })

    it('calls the global address, and the EU one for a workspace on the Europe route', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [] }))

        await POST(request())
        vi.mocked(workspaceAiRegion).mockResolvedValueOnce('eu')
        await POST(request())

        expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['https://openrouter.ai/api/v1/chat/completions', 'https://eu.openrouter.ai/api/v1/chat/completions'])
    })

    it('says in a sentence the chat shows that Europe does not offer a model, instead of OpenRouter’s 404', async () => {
        vi.mocked(workspaceAiRegion).mockResolvedValueOnce('eu')
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ error: { message: 'No endpoints found supporting your data region.', code: 404 } }, { status: 404 }))

        const response = await POST(request())

        expect(response.status).toBe(403)
        expect(((await response.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: 'rerun_model_not_in_region', message: expect.stringContaining('Europe') })
    })

    it('spends the dedicated Rerun key, not the hub key', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [] }))

        await POST(request())

        const init = fetchMock.mock.calls[0]?.[1] as RequestInit
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer max-key')
    })

    // A fresh Response per call: the metering wrapper reads the body, and one shared instance can
    // only be read once.
    async function upstreamModelFor(model: string) {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.001 } }))
        await (await POST(request(model))).text()
        const sent = JSON.parse((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body as string) as { model: string; messages: unknown[] }
        expect(sent.messages).toHaveLength(1)
        return sent.model
    }

    // The aliases are the whole contract with the boxes: they name a tier, the hub says what it runs.
    it('resolves each tier to its own model', async () => {
        expect(await upstreamModelFor(RERUN_MODELS.fast)).toBe(RERUN_UPSTREAM_MODELS.fast)
        expect(await upstreamModelFor(RERUN_MODELS.balanced)).toBe(RERUN_UPSTREAM_MODELS.balanced)
        expect(await upstreamModelFor(RERUN_MODELS.smart)).toBe(RERUN_UPSTREAM_MODELS.smart)
    })

    it('asks Fast for a low reasoning effort and leaves the other tiers as the box sent them', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [] }))
        const sentReasoning = async (model: string) => {
            await (await POST(request(model, { reasoning: { enabled: true } }))).text()
            return (JSON.parse((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body as string) as { reasoning: unknown }).reasoning
        }

        expect(await sentReasoning(RERUN_MODELS.fast)).toEqual({ effort: 'low' })
        expect(await sentReasoning(RERUN_MODELS.balanced)).toEqual({ enabled: true })
        expect(await sentReasoning(RERUN_MODELS.smart)).toEqual({ enabled: true })
    })

    // The box sends the system prompt in two blocks (stable, then what moves between turns) and does
    // not know what model a tier runs: the hub marks each block and the prefix up to the last message
    // for an hour, and only for an Anthropic model.
    it('asks an Anthropic model to cache each system block and the prefix, and leaves the others to cache on their own', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [] }))
        const messages = [
            { role: 'system', content: 'stable rules' },
            { role: 'system', content: 'today is Monday' },
            { role: 'user', content: 'hi' },
        ]
        const sentCaching = async (model: string) => {
            await (await POST(request(model, { messages }))).text()
            return JSON.parse((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body as string) as Record<string, unknown>
        }
        const hour = { type: 'ephemeral', ttl: '1h' }

        for (const tier of ['fast', 'balanced', 'smart'] as const) {
            const sent = await sentCaching(RERUN_MODELS[tier])
            if (RERUN_UPSTREAM_MODELS[tier].startsWith('anthropic/')) {
                expect(sent.cache_control).toEqual(hour)
                expect(sent.provider).toEqual({ order: ['anthropic'] })
                expect(sent.messages).toEqual([
                    { role: 'system', content: [{ type: 'text', text: 'stable rules', cache_control: hour }] },
                    { role: 'system', content: [{ type: 'text', text: 'today is Monday', cache_control: hour }] },
                    { role: 'user', content: 'hi' },
                ])
            } else {
                expect(sent.cache_control).toBeUndefined()
                expect(sent.provider).toBeUndefined()
                expect(sent.messages).toEqual(messages)
            }
        }
    })

    // A run nobody waits on (a routine, a webhook, a coworker's call) says so in a header: its tail
    // is cached five minutes, its system blocks keep the hour the coworker's next run reads them in.
    // Anything else, a box that predates the header included, keeps the hour throughout.
    it('caches the tail for five minutes when the box asks for it, an hour otherwise', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [] }))
        const messages = [{ role: 'system', content: 'stable rules' }, { role: 'user', content: 'hi' }]
        const sentControl = async (ttl?: string) => {
            const req = request(RERUN_MODELS.balanced, { messages })
            if (ttl) req.headers.set(PROMPT_CACHE_TTL_HEADER, ttl)
            await (await POST(req)).text()
            const sent = JSON.parse((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body as string) as { cache_control: unknown; messages: Array<{ content: unknown }> }
            expect(sent.messages[0].content).toEqual([{ type: 'text', text: 'stable rules', cache_control: { type: 'ephemeral', ttl: '1h' } }])
            return sent.cache_control
        }
        expect(await sentControl('5m')).toEqual({ type: 'ephemeral', ttl: '5m' })
        expect(await sentControl()).toEqual({ type: 'ephemeral', ttl: '1h' })
        expect(await sentControl('2d')).toEqual({ type: 'ephemeral', ttl: '1h' })
    })

    // A box still on the id Balanced used to be gets the current model rather than a 400, and the
    // shared key cannot be pointed at a model of the caller's choosing.
    it('rewrites anything that is not a tier into Balanced', async () => {
        expect(await upstreamModelFor('qwen/qwen3.7-max')).toBe(RERUN_UPSTREAM_MODELS.balanced)
        expect(await upstreamModelFor('anthropic/claude-fable-5.1')).toBe(RERUN_UPSTREAM_MODELS.balanced)
    })

    it('bills the call to the coworker the box names', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.001 } }))
        vi.mocked(recordRerunUsage).mockResolvedValue()
        const req = request()
        req.headers.set('x-rerun-agent', 'prospector')

        await (await POST(req)).text()

        expect(recordRerunUsage).toHaveBeenLastCalledWith(expect.objectContaining({ engineAgentId: 'prospector' }))
    })

    it('hands the box the cost its credit was debited, and records what OpenRouter charged', async () => {
        vi.stubEnv('RERUN_CREDIT_PRICE_MULTIPLIER', '1.25')
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.001 } }))
        vi.mocked(recordRerunUsage).mockResolvedValue()

        const answer = (await (await POST(request())).json()) as { usage: { cost: number } }

        expect(answer.usage.cost).toBeCloseTo(0.00125, 10)
        expect(recordRerunUsage).toHaveBeenLastCalledWith(expect.objectContaining({ costMicros: 1000 }))
    })

    it('hands the box the cost OpenRouter charged when the credit is sold at cost', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.001 } }))
        vi.mocked(recordRerunUsage).mockResolvedValue()

        const answer = (await (await POST(request())).json()) as { usage: { cost: number } }

        expect(answer.usage.cost).toBe(0.001)
    })

    it('logs a usage that could not be recorded', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.001 } }))
        vi.mocked(recordRerunUsage).mockRejectedValue(new Error('[credit] failed to take 1000 micros off workspace 1: db down'))
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

        const response = await POST(request())
        await response.text()
        await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('[llm] usage not recorded', '[credit] failed to take 1000 micros off workspace 1: db down'))
        expect(response.status).toBe(200)
    })

    // A box that gives up on a call (its run stopped, its tool timed out) must not leave OpenRouter
    // generating, and billing, an answer nobody will read.
    it('cancels the upstream stream when the box hangs up', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [] }))
        const box = new AbortController()
        const req = request(RERUN_MODEL, { stream: true })

        await POST(new Request(req, { signal: box.signal }))
        box.abort()

        const init = fetchMock.mock.calls[0]?.[1] as RequestInit
        expect(init.signal?.aborted).toBe(true)
    })

    // OpenRouter bills a non-streaming answer in full even when the call is cancelled, so the only
    // thing an abort would achieve is losing the usage frame the budget is decremented from.
    it('keeps a non-streaming call alive so its cost is still recorded', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [] }))
        const box = new AbortController()
        const req = request()

        await POST(new Request(req, { signal: box.signal }))
        box.abort()

        const init = fetchMock.mock.calls[0]?.[1] as RequestInit
        expect(init.signal).toBeUndefined()
    })

    // The box only keeps "Provider returned error"; the reason the model provider gave is in the body.
    it('logs the body of a refused call and still hands it to the box untouched', async () => {
        const refusal = JSON.stringify({ error: { message: 'Provider returned error', code: 400, metadata: { raw: 'messages.3: text content blocks must be non-empty', provider_name: 'Anthropic' } } })
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(refusal, { status: 400 }))
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

        const res = await POST(request())

        expect(res.status).toBe(400)
        expect(await res.text()).toBe(refusal)
        await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('[llm] upstream refused', expect.objectContaining({ status: 400, workspaceId: 1, body: refusal })))
    })

    it('does not fall back to the hub key', async () => {
        delete process.env.RERUN_MAX_API_KEY
        const fetchMock = vi.spyOn(globalThis, 'fetch')

        const res = await POST(request())

        expect(res.status).toBe(503)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    describe('a workspace of an organization', () => {
        const AGENCY_CATALOG = normalizeCatalog([
            { ...RERUN_CATALOG_ENTRIES[2]!, model: 'openai/gpt-agency' },
            { id: 'kimi', name: 'Kimi', description: null, model: 'moonshotai/kimi-k2', contextLength: 262_144, tier: null },
        ])
        const ORGANIZATION_KEY = { sealed: 'sk-or-agency', error: null, owner: { holder: 'organization' as const, organizationId: 'org' } }
        const PLAN: WorkspaceModelPlan = { organizationId: 'org', catalog: AGENCY_CATALOG, settings: null, key: ORGANIZATION_KEY, capMicros: 5_000_000 }

        beforeEach(() => {
            vi.mocked(workspaceModelPlanOf).mockResolvedValue(PLAN)
            vi.mocked(workspaceKeySpentThisMonth).mockResolvedValue(0)
            vi.mocked(markModelKey).mockClear()
        })

        afterEach(() => vi.mocked(workspaceModelPlanOf).mockResolvedValue(null))

        it('still calls its model with its key once the credits are closed', async () => {
            vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue({ workspaceId: 1, closed: true } as Awaited<ReturnType<typeof getWorkspaceBudgetByEngineKey>>)
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.002 } }))

            expect((await POST(request(RERUN_MODELS.smart))).status).toBe(200)
        })

        it('calls its model with its key, records the call against it and takes no credit', async () => {
            vi.mocked(hasRemainingBudget).mockReturnValue(false)
            vi.mocked(recordRerunUsage).mockClear()
            const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.002, prompt_tokens: 10, completion_tokens: 5 } }))

            const response = await POST(request(RERUN_MODELS.smart))
            await response.text()

            expect(response.status).toBe(200)
            const init = fetchMock.mock.calls[0]?.[1] as RequestInit
            expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-agency')
            expect(JSON.parse(init.body as string).model).toBe('openai/gpt-agency')
            expect(recordOrganizationKeyUsage).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 1, model: 'openai/gpt-agency', tier: 'smart', costMicros: 2000 }))
            expect(recordRerunUsage).not.toHaveBeenCalled()
            vi.mocked(hasRemainingBudget).mockReturnValue(true)
        })

        it('runs at cost on its key, whatever the margin on the Rerun credit', async () => {
            vi.stubEnv('RERUN_CREDIT_PRICE_MULTIPLIER', '1.25')
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage: { cost: 0.002 } }))

            const answer = (await (await POST(request(RERUN_MODELS.smart))).json()) as { usage: { cost: number } }

            expect(answer.usage.cost).toBe(0.002)
            expect(recordOrganizationKeyUsage).toHaveBeenLastCalledWith(expect.objectContaining({ costMicros: 2000 }))
        })

        it("keeps Rerun's model on a tier it left empty", async () => {
            expect(await upstreamModelFor(RERUN_MODELS.fast)).toBe(RERUN_UPSTREAM_MODELS.fast)
        })

        it('runs a model of its catalogue, recorded without a tier', async () => {
            vi.mocked(recordOrganizationKeyUsage).mockClear()

            expect(await upstreamModelFor('kimi')).toBe('moonshotai/kimi-k2')
            expect(recordOrganizationKeyUsage).toHaveBeenCalledWith(expect.objectContaining({ model: 'moonshotai/kimi-k2', tier: null }))
        })

        it('refuses a model the workspace is not allowed, without calling it', async () => {
            vi.mocked(workspaceModelPlanOf).mockResolvedValue({ ...PLAN, settings: { allowed: [RERUN_MODELS.balanced], defaultModel: null, monthlyCapUsd: null } })
            const fetchMock = vi.spyOn(globalThis, 'fetch')

            const response = await POST(request('kimi'))

            expect(response.status).toBe(403)
            expect(await response.json()).toEqual({ error: 'rerun_model_not_allowed' })
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('pays with the key of the workspace and tells the workspace when it is refused', async () => {
            const workspaceKey = { sealed: 'sk-or-client', error: null, owner: { holder: 'workspace' as const, workspaceId: 1 } }
            vi.mocked(workspaceModelPlanOf).mockResolvedValue({ ...PLAN, key: workspaceKey })
            const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ error: { message: 'No auth' } }, { status: 401 }))
            vi.spyOn(console, 'error').mockImplementation(() => {})

            await (await POST(request('kimi'))).text()

            expect(((fetchMock.mock.calls[0]?.[1] as RequestInit).headers as Record<string, string>).Authorization).toBe('Bearer sk-or-client')
            expect(markModelKey).toHaveBeenCalledWith(workspaceKey.owner, 'refused')
        })

        it('stops a workspace that spent its monthly cap, without calling the model', async () => {
            vi.mocked(workspaceKeySpentThisMonth).mockResolvedValue(5_000_000)
            const fetchMock = vi.spyOn(globalThis, 'fetch')

            const response = await POST(request())

            expect(response.status).toBe(402)
            expect(await response.json()).toEqual({ error: 'rerun_budget_exhausted' })
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('tells the organization its key was refused', async () => {
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ error: { message: 'Insufficient credits' } }, { status: 402 }))
            vi.spyOn(console, 'error').mockImplementation(() => {})

            await (await POST(request())).text()

            expect(markModelKey).toHaveBeenCalledWith(ORGANIZATION_KEY.owner, 'out_of_funds')
        })

        it('writes nothing about a key whose state did not change', async () => {
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [] }))
            await (await POST(request())).text()

            vi.mocked(workspaceModelPlanOf).mockResolvedValue({ ...PLAN, key: { ...ORGANIZATION_KEY, error: 'out_of_funds' } })
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ error: { message: 'Insufficient credits' } }, { status: 402 }))
            vi.spyOn(console, 'error').mockImplementation(() => {})
            await (await POST(request())).text()

            expect(markModelKey).not.toHaveBeenCalled()
        })

        it('clears the refusal once a call goes through again', async () => {
            vi.mocked(workspaceModelPlanOf).mockResolvedValue({ ...PLAN, key: { ...ORGANIZATION_KEY, error: 'refused' } })
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [] }))

            await (await POST(request())).text()

            expect(markModelKey).toHaveBeenCalledWith(ORGANIZATION_KEY.owner, null)
        })

        // On the credit, the catalogue is the three tiers on Rerun's models, each allowed or not.
        it('runs the tiers on the credit, and refuses one the workspace is not allowed', async () => {
            const onCredit: WorkspaceModelPlan = { ...PLAN, catalog: RERUN_CATALOG_ENTRIES, key: null, capMicros: null }
            vi.mocked(workspaceModelPlanOf).mockResolvedValue(onCredit)
            expect(await upstreamModelFor(RERUN_MODELS.smart)).toBe(RERUN_UPSTREAM_MODELS.smart)

            vi.mocked(workspaceModelPlanOf).mockResolvedValue({ ...onCredit, settings: { allowed: [RERUN_MODELS.fast], defaultModel: null, monthlyCapUsd: null } })
            expect((await POST(request(RERUN_MODELS.smart))).status).toBe(403)
        })
    })
})
