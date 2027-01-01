import { after } from 'next/server'
import { openRouterApiBase, PROMPT_CACHE_TTL_HEADER, promptCacheTtlOf, RERUN_BUDGET_ERROR_CODE, RERUN_BUDGET_MODEL_SCOPE, rerunTierOf, withAnthropicCacheBreakpoints, type AiRegion, type CatalogEntry, type PromptCacheTtl } from '@rerun/contracts'
import { notInRegionAnswer, readChatRequest } from '@/lib/ai/openrouter'
import { bearerToken } from '@/lib/secure-compare'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { RERUN_TIER_REASONING, RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { meteredFetch, type OpenRouterUsage } from '@/ee/lib/billing/openrouter-usage'
import { rerunCreditBilledMicros, rerunCreditPriceMultiplier } from '@/ee/lib/billing/rerun-credit-price'
import { notifyBudgetExhausted } from '@/ee/services/budgetNotification.service'
import { addWorkspaceKeySpend, markModelKey, openModelKey, workspaceKeySpentThisMonth, workspaceModelPlanOf } from '@/ee/services/organization-workspace-models.service'
import { allowedEntries, everyLevelOnKey, keyOfLevel, routeModel, someLevelOnKey, upstreamModelOf, type PlanKey, type WorkspaceModelPlan } from './workspace-model-route'
import { ensureCurrentPeriod, getWorkspaceBudgetByEngineKey, hasRemainingBudget, RERUN_CREDIT_PAUSED_ERROR, recordOrganizationKeyUsage, recordRerunUsage } from '@/ee/services/rerunBudget.service'

// The workspace's route: the same key reaches only that region's providers on eu. or us.openrouter.ai.
const completionsUrl = (region: AiRegion) => `${openRouterApiBase(region)}/chat/completions`

// An OpenAI model on OpenRouter caches its prompt on its own, an Anthropic one only when asked, and
// the boxes cannot ask on the `rerun` provider: they do not know what model a tier runs. The
// rewrite marks each system block the box sent and the prefix up to the last message, so each step
// of a run reads what the one before it wrote; pinning Anthropic keeps that step on the provider
// holding the cache.
const ANTHROPIC_PROVIDER = { provider: { order: ['anthropic'] } }

// A model the workspace's organization does not offer it: refused, never swapped for another.
const MODEL_NOT_ALLOWED_ERROR = 'rerun_model_not_allowed'

// The OpenRouter model a coworker on the Rerun connection runs, as this proxy would send it: the
// organization's catalogue first, Rerun's tiers otherwise. Null for a model the organization refuses.
export async function rerunUpstreamModel(workspaceId: number, model: string): Promise<string | null> {
    const plan = await workspaceModelPlanOf(workspaceId)
    if (!plan) return RERUN_UPSTREAM_MODELS[rerunTierOf(model)]
    const route = routeModel(plan, model)
    return 'refused' in route ? null : upstreamModelOf(route.entry, RERUN_UPSTREAM_MODELS)
}

// A refusal for want of credit. Where a key pays for some levels and the credit for others, it stops the level asked for alone.
function creditRefusal(error: string, plan: WorkspaceModelPlan | null): Response {
    const mixed = plan !== null && someLevelOnKey(plan) && !everyLevelOnKey(plan)
    return Response.json({ error, ...(mixed && { scope: RERUN_BUDGET_MODEL_SCOPE }) }, { status: 402 })
}

// What pays for a workspace's models: the OpenRouter keys (its own, else its organization's for the levels they
// pay for), and the Rerun credit as soon as it pays for one of them.
export async function workspaceModelKey(workspaceId: number): Promise<{ keys: string[]; credit: boolean }> {
    const plan = await workspaceModelPlanOf(workspaceId)
    if (!plan) return { keys: [], credit: true }
    const payers = new Set(allowedEntries(plan).map(level => keyOfLevel(plan, level)))
    return { keys: [...payers].flatMap(key => (key ? [openModelKey(key)] : [])), credit: payers.has(null) }
}

export async function POST(req: Request) {
    const token = bearerToken(req)
    if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    // Only a box the hub knows gets its body read.
    const resolved = await getWorkspaceBudgetByEngineKey(token)
    if (!resolved) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await readChatRequest(req)
    if (body instanceof Response) return body

    // The box names an alias, the hub says what it resolves to. Rewriting rather than refusing an
    // unknown id is what lets a box that has not self-updated keep running the current model, and
    // it is the guard on the shared key too: nothing else can be asked for on it.
    let tier = rerunTierOf(body.model)
    const cacheTtl = promptCacheTtlOf(req.headers.get(PROMPT_CACHE_TTL_HEADER))

    // A workspace of an organization picks from the levels of its profile, allowed ones only, and the level says
    // what pays for this call: a key, which debits no credit, or the credit.
    const [plan, region] = await Promise.all([workspaceModelPlanOf(resolved.workspaceId), workspaceAiRegion(resolved.workspaceId)])
    if (plan) {
        const route = routeModel(plan, body.model)
        if ('refused' in route) return Response.json({ error: MODEL_NOT_ALLOWED_ERROR }, { status: 403 })
        const key = keyOfLevel(plan, route.entry)
        if (key) return withModelKey(req, body, { workspaceId: resolved.workspaceId, plan, key, entry: route.entry, cacheTtl, region })
        if (route.entry.tier) tier = route.entry.tier
    }
    // Read by the box as a spent credit, which is what pauses its routines and moves a run to its backup.
    // Nobody is told anything ran out: the app words it without credits.
    if (resolved.closed) return creditRefusal(RERUN_BUDGET_ERROR_CODE, plan)

    const model = RERUN_UPSTREAM_MODELS[tier]
    const reasoning = RERUN_TIER_REASONING[tier]

    // The Rerun models spend their own OpenRouter key, apart from the hub's internal one (transcription,
    // re-rank, company analysis) and from the embedding one: it is the only key a signed-up user
    // can reach, so an abusive workspace drains it alone.
    const demoKey = process.env.RERUN_MAX_API_KEY
    if (!demoKey) return Response.json({ error: 'Demo models unavailable' }, { status: 503 })

    if (resolved.paused) return creditRefusal(RERUN_CREDIT_PAUSED_ERROR, plan)

    const budget = await ensureCurrentPeriod(resolved)
    if (!hasRemainingBudget(budget)) {
        after(() => notifyBudgetExhausted(budget.workspaceId))
        return creditRefusal(RERUN_BUDGET_ERROR_CODE, plan)
    }

    const engineAgentId = req.headers.get('x-rerun-agent')
    const settle = (usage: OpenRouterUsage) => {
        if (typeof usage.cost !== 'number') return
        void recordRerunUsage({
            workspaceId: budget.workspaceId,
            engineAgentId,
            model,
            tier,
            inputTokens: usage.prompt_tokens ?? 0,
            outputTokens: usage.completion_tokens ?? 0,
            costMicros: Math.round(usage.cost * MICROS_PER_USD),
        }).catch(logUsageFailure)
    }

    // The wrapper asks OpenRouter for the real credit cost and reads it back from the last frame:
    // `settle` gets what we pay, the credit is debited that times its price multiplier, and the box
    // reads the debited cost in that same frame, so its runs add up to what the credit lost. At cost,
    // every byte passes through untouched.
    //
    // A box that hangs up stops a streaming generation, and its bill, upstream. A non-streaming one
    // runs to the end and is billed in full whatever we do, so its answer is left to arrive: aborting
    // it would only lose the usage frame `settle` needs.
    const upstream = await meteredFetch(settle, rerunCreditPriceMultiplier() === 1 ? {} : { billedMicros: rerunCreditBilledMicros })(completionsUrl(region), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${demoKey}` },
        body: JSON.stringify({ ...(model.startsWith('anthropic/') ? { ...withAnthropicCacheBreakpoints(body, cacheTtl), ...ANTHROPIC_PROVIDER } : body), model, ...(reasoning ? { reasoning } : {}) }),
        signal: body.stream === true ? req.signal : undefined,
    })
    if (!upstream.ok) after(() => logUpstreamRefusal(upstream.clone(), { workspaceId: budget.workspaceId, engineAgentId, model }))
    return (!upstream.ok && (await notInRegionAnswer(upstream, region))) || upstream
}

type KeyCall = { workspaceId: number; plan: WorkspaceModelPlan; key: PlanKey; entry: CatalogEntry; cacheTtl: PromptCacheTtl; region: AiRegion }

// A level of an organization's workspace that a key pays for, its own or the organization's: the
// catalogue's model, the key, the cap, and no credit taken. The credit is not even read, so one never
// given still runs.
async function withModelKey(req: Request, body: Record<string, unknown>, call: KeyCall): Promise<Response> {
    const { workspaceId, plan, key, entry } = call
    // Reads as a workspace out of credit, which the app already words as "ask your organization".
    if (plan.capMicros !== null && (await workspaceKeySpentThisMonth(workspaceId)) >= plan.capMicros) return creditRefusal(RERUN_BUDGET_ERROR_CODE, plan)

    const model = upstreamModelOf(entry, RERUN_UPSTREAM_MODELS)
    const engineAgentId = req.headers.get('x-rerun-agent')
    const settle = (usage: OpenRouterUsage) => {
        if (typeof usage.cost !== 'number') return
        const costMicros = Math.round(usage.cost * MICROS_PER_USD)
        addWorkspaceKeySpend(workspaceId, costMicros)
        void recordOrganizationKeyUsage({ workspaceId, engineAgentId, model, tier: entry.tier, inputTokens: usage.prompt_tokens ?? 0, outputTokens: usage.completion_tokens ?? 0, costMicros }).catch(logUsageFailure)
    }
    // Only Rerun's own tiers keep Rerun's reasoning: a model the organization picked takes what the box sent.
    const reasoning = entry.tier && model === RERUN_UPSTREAM_MODELS[entry.tier] ? RERUN_TIER_REASONING[entry.tier] : undefined
    const upstream = await meteredFetch(settle)(completionsUrl(call.region), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openModelKey(key)}` },
        body: JSON.stringify({ ...(model.startsWith('anthropic/') ? { ...withAnthropicCacheBreakpoints(body, call.cacheTtl), ...ANTHROPIC_PROVIDER } : body), model, ...(reasoning ? { reasoning } : {}) }),
        signal: body.stream === true ? req.signal : undefined,
    })
    // A key revoked or out of funds is its holder's to fix: the console says so on the organization's or
    // the workspace's page, until a call goes through again. Written only when it changes, never on each call.
    const keyError = upstream.status === 402 ? 'out_of_funds' : upstream.status === 401 ? 'refused' : upstream.ok ? null : key.error
    if (keyError !== key.error) after(() => markModelKey(key.owner, keyError))
    if (!upstream.ok) after(() => logUpstreamRefusal(upstream.clone(), { workspaceId, engineAgentId, model }))
    return (!upstream.ok && (await notInRegionAnswer(upstream, call.region))) || upstream
}

// The answer has gone to the box by then: a debit or a record that did not land can only be said here.
function logUsageFailure(err: unknown): void {
    console.error('[llm] usage not recorded', err instanceof Error ? err.message : err)
}

// The box only keeps OpenRouter's top-level message, "Provider returned error", while the reason the
// model provider gave sits in the body (`error.metadata.raw`). Without this line a refusal that
// repeats on every retry of a conversation leaves nothing to go on.
async function logUpstreamRefusal(response: Response, context: { workspaceId: number; engineAgentId: string | null; model: string }): Promise<void> {
    const body = await response.text().catch(() => '')
    console.error('[llm] upstream refused', { status: response.status, ...context, body: body.slice(0, 2000) })
}
