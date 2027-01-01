import { DAY_MS, LOW_CREDIT_SHARE, type RerunTier } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { rerunCreditBilledMicros } from '@/ee/lib/billing/rerun-credit-price'
import { billedMicros } from '@/lib/paid-data/pricing'
import { featuresOfWorkspaceRow } from '@/lib/workspace/features.server'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { emitWebhookEvent, workspaceListensTo } from '@/lib/webhooks/emit'

export type WorkspaceBudget = {
    workspaceId: number
    budgetMicros: number
    usedMicros: number
    // Credit that does not reset with the month: the signup allowance, and anything granted by
    // hand. Spent only once the monthly budget is exhausted.
    topupMicros: number
    periodAnchor: string | null
    currentPeriodEnd: string | null
    // A member paused the credit: nothing may spend it until someone resumes it.
    paused: boolean
    // An organization runs the workspace and hands its credit out: no month brings any back.
    managed: boolean
    // That organization closed the credit: nothing may spend it, and nothing says so to the client.
    closed: boolean
}

// The 402 body of a call refused because the credit is paused, so it is never read as used up.
export const RERUN_CREDIT_PAUSED_ERROR = 'rerun_credit_paused'

// The Rerun credit of one workspace. The foreman reaches it straight from the session,
// where a box asks for it through its engine key.
export async function getWorkspaceBudget(workspaceId: number): Promise<WorkspaceBudget | null> {
    const supabase = createServiceRoleClient()
    const { data: ws } = await selectMaybeSingle(supabase, 'workspaces', ['id', 'rerun_budget_micros', 'rerun_used_micros', 'rerun_topup_micros', 'rerun_period_anchor', 'current_period_end', 'rerun_credit_paused_at', 'organization_id', 'organization_settings', 'access_profile_id'] as const, { id: workspaceId })
    if (!ws) return null
    const managed = isManagedWorkspace(ws)

    return {
        workspaceId: ws.id,
        budgetMicros: ws.rerun_budget_micros ?? 0,
        usedMicros: ws.rerun_used_micros ?? 0,
        topupMicros: ws.rerun_topup_micros ?? 0,
        periodAnchor: ws.rerun_period_anchor,
        currentPeriodEnd: ws.current_period_end,
        paused: ws.rerun_credit_paused_at !== null,
        managed,
        closed: managed && !(await featuresOfWorkspaceRow(ws)).credits,
    }
}

// Resolve the workspace budget from the Rerun proxy bearer token, which is the engine's
// RERUN_API_KEY: the same identity it proves on every other hub door.
export async function getWorkspaceBudgetByEngineKey(token: string): Promise<WorkspaceBudget | null> {
    const engine = await authenticateEngineToken(token)
    if (!engine) return null

    return getWorkspaceBudget(engine.workspaceId)
}

function addOneMonth(iso: string): number {
    const d = new Date(iso)
    d.setMonth(d.getMonth() + 1)
    return d.getTime()
}

// Lazy monthly reset: a safety net for the gap between Stripe webhooks and for
// non-Stripe (invitation-code) workspaces that never receive a renewal event.
// Anchored purely on a rolling month from rerun_period_anchor, which the reset
// self-advances so it fires at most once per month. It must NOT key off
// current_period_end: that date is the webhook's job to advance, and a stale
// (past) value would otherwise wipe usage on every request.
export async function ensureCurrentPeriod(budget: WorkspaceBudget): Promise<WorkspaceBudget> {
    // A managed workspace with nothing left keeps what it spent: zeroing it would make credit given then
    // used up read as credit never given. The next allocation leaves a top-up, and the reset runs again.
    if (budget.managed && budget.budgetMicros === 0 && budget.topupMicros === 0) return budget
    // A workspace that never went through a Stripe renewal (retired invitation code, admin comp) carries no
    // anchor, and without one the reset below can never fire: its credit would be spent once and
    // never refill. Stamp one and leave the usage alone, so the first month starts here.
    if (!budget.periodAnchor) return stampPeriod(budget, false)
    if (Date.now() < addOneMonth(budget.periodAnchor)) return budget

    return stampPeriod(budget, true)
}

// When the month's credit comes back, null for a workspace that has none to come back.
export function creditResetsAt({ budgetMicros, periodAnchor }: WorkspaceBudget): Date | null {
    return budgetMicros > 0 && periodAnchor ? new Date(addOneMonth(periodAnchor)) : null
}

// The counter is only written when it is being reset: rewriting the value we read would clobber the
// increment of a call that settled in between.
async function stampPeriod(budget: WorkspaceBudget, reset: boolean): Promise<WorkspaceBudget> {
    const supabase = createServiceRoleClient()
    const anchor = new Date().toISOString()
    const update: Database['public']['Tables']['workspaces']['Update'] = reset ? { rerun_used_micros: 0, rerun_period_anchor: anchor } : { rerun_period_anchor: anchor }

    // A failed write still answers with the new month: the next call stamps it again, and refusing
    // this one would tell the workspace its credit is spent while it is not.
    const { error } = await supabase.from('workspaces').update<Database['public']['Tables']['workspaces']['Update']>(update).eq('id', budget.workspaceId)
    if (error) console.error('[credit] failed to stamp the period', budget.workspaceId, error.message)
    return { ...budget, usedMicros: reset ? 0 : budget.usedMicros, periodAnchor: anchor }
}

// The month's budget first, then the top-up. `consume_rerun_credit` takes the top-up down as it
// spends it, so what is left of the month cannot be counted against the whole of it: past the
// budget, the top-up is the remainder on its own.
export function remainingMicros(budget: Pick<WorkspaceBudget, 'budgetMicros' | 'usedMicros' | 'topupMicros'>): number {
    return Math.max(budget.budgetMicros - budget.usedMicros, 0) + budget.topupMicros
}

export function hasRemainingBudget(budget: WorkspaceBudget): boolean {
    return remainingMicros(budget) > 0
}

// A one-off credit that survives the monthly reset. The signup allowance goes through here. Answers
// whether it landed.
export async function grantRerunTopup(workspaceId: number, micros: number): Promise<boolean> {
    const { error } = await createServiceRoleClient().rpc('grant_rerun_topup', { p_workspace_id: workspaceId, p_micros: micros })
    if (error) console.error('[credit] failed to grant a top-up', workspaceId, error.message)
    return !error
}

// engineAgentId is the coworker that made the call, null when the box did not say. A model of an
// organization's catalogue is no tier: null.
type RerunUsage = { workspaceId: number; engineAgentId?: string | null; model: string; tier: RerunTier | null; inputTokens: number; outputTokens: number; costMicros: number }

// A debit that did not land still records the call, so what was spent can be found again, then
// throws: the caller is the one that knows how loud to be. `costMicros` is what OpenRouter charged;
// the workspace is debited that times the credit's price multiplier.
export async function recordRerunUsage(params: RerunUsage): Promise<void> {
    const billed = rerunCreditBilledMicros(params.costMicros)
    // Spends the month's budget first and falls through to the top-up, which is what keeps a
    // signup allowance from being wiped by the plan's budget landing on the row.
    const debit = await consumeRerunCredit(params.workspaceId, billed)
    await insertRerunUsage(params, billed)
    if (debit) throw debit
    void announceLowCredit(params.workspaceId, billed)
}

async function consumeRerunCredit(workspaceId: number, micros: number): Promise<Error | null> {
    const { error } = await createServiceRoleClient().rpc('consume_rerun_credit', { p_workspace_id: workspaceId, p_micros: micros })
    return error ? new Error(`[credit] failed to take ${micros} micros off workspace ${workspaceId}: ${error.message}`) : null
}

// Told once, on the call that crosses the line: the one before it still had more than the share.
export function crossesLowCredit(budget: Pick<WorkspaceBudget, 'budgetMicros' | 'usedMicros' | 'topupMicros'>, spentMicros: number): boolean {
    const total = budget.budgetMicros + budget.topupMicros
    if (total <= 0 || spentMicros <= 0) return false
    const threshold = total * LOW_CREDIT_SHARE
    const after = remainingMicros(budget)
    return after < threshold && after + spentMicros >= threshold
}

export async function announceLowCredit(workspaceId: number, spentMicros: number): Promise<void> {
    try {
        if (!(await workspaceListensTo(workspaceId, 'credit.low'))) return
        const budget = await getWorkspaceBudget(workspaceId)
        if (!budget || !crossesLowCredit(budget, spentMicros)) return
        await emitWebhookEvent(workspaceId, {
            type: 'credit.low',
            dedupKey: `credit:low:${budget.periodAnchor ?? 'none'}:${budget.topupMicros}`,
            data: { credit: { remaining_micros: remainingMicros(budget), budget_micros: budget.budgetMicros, topup_micros: budget.topupMicros, resets_at: creditResetsAt(budget)?.toISOString() ?? null } },
        })
    } catch (err) {
        console.error('[credit] failed to announce low credit', err)
    }
}

// What Rerun paid OpenRouter, without taking it off the workspace's credit: the onboarding foreman
// is on the house, and the admin stats still count what it cost.
export async function logRerunUsage(params: RerunUsage): Promise<void> {
    await insertRerunUsage(params, null)
}

// A call an organization paid with its own key: recorded for its console, never taken from the credit.
export async function recordOrganizationKeyUsage(params: RerunUsage): Promise<void> {
    await insertRerunUsage(params, null, 'organization')
}

// `cost_micros` is what OpenRouter charged, `billed_micros` what came off the credit. `debitedMicros`
// is null for a call nobody was debited for, recorded with 0.
async function insertRerunUsage(params: RerunUsage, debitedMicros: number | null, paidBy: 'rerun' | 'organization' = 'rerun'): Promise<void> {
    const { error } = await createServiceRoleClient()
        .from('rerun_usage_events')
        .insert<Database['public']['Tables']['rerun_usage_events']['Insert']>({
            workspace_id: params.workspaceId,
            engine_agent_id: params.engineAgentId ?? null,
            billed: debitedMicros !== null,
            billed_micros: debitedMicros ?? 0,
            paid_by: paidBy,
            model: params.model,
            tier: params.tier,
            input_tokens: params.inputTokens,
            output_tokens: params.outputTokens,
            cost_micros: params.costMicros,
        })
    if (error) throw new Error(`[credit] failed to record the usage of workspace ${params.workspaceId} (${params.costMicros} micros): ${error.message}`)
}

// A paid data call: what Treg charged us and what the workspace is billed for it, off the same
// credit as the models. A call nobody was charged for is still recorded, a miss is worth seeing.
export async function recordPaidDataUsage(event: Database['public']['Tables']['paid_data_events']['Insert']): Promise<void> {
    const debit = event.billed_micros ? await consumeRerunCredit(event.workspace_id, event.billed_micros) : null
    const { error } = await createServiceRoleClient().from('paid_data_events').insert<Database['public']['Tables']['paid_data_events']['Insert']>(event)
    if (debit) throw debit
    if (error) throw new Error(`[credit] failed to record the paid data call of workspace ${event.workspace_id}: ${error.message}`)
}

export type PendingPaidCall = { capability: string; outcome: string; providerCostMicros: number }

// What the generations of a workspace still being made will bill once they are: the credit check
// counts it, or a batch started side by side would pass on the credit none of them has spent yet.
// A day back at most: the sweep settles anything older long before.
export async function pendingPaidMicros(workspaceId: number): Promise<number> {
    const since = new Date(Date.now() - DAY_MS).toISOString()
    const { data } = await selectMany(createServiceRoleClient(), 'paid_data_events', ['provider_cost_micros'] as const, { workspace_id: workspaceId, outcome: 'pending', created_at: { gte: since } })
    return (data ?? []).reduce((sum, row) => sum + billedMicros(row.provider_cost_micros), 0)
}

export type StalePaidCall = { workspaceId: number; tregCallId: string; providerCostMicros: number }

// The generations nobody is waiting for any more: older than an engine waits, recent enough for
// Treg to still know them.
export async function stalePendingPaidCalls(olderThanMs: number, maxAgeMs: number): Promise<StalePaidCall[]> {
    const now = Date.now()
    const { data, error } = await selectMany(
        createServiceRoleClient(),
        'paid_data_events',
        ['workspace_id', 'treg_call_id', 'provider_cost_micros'] as const,
        { outcome: 'pending', treg_call_id: { notNull: true }, created_at: { gte: new Date(now - maxAgeMs).toISOString(), lt: new Date(now - olderThanMs).toISOString() } },
        { column: 'created_at', ascending: true },
        500,
    )
    if (error) throw new Error(error.message)
    return (data ?? []).flatMap(row => (row.treg_call_id ? [{ workspaceId: row.workspace_id, tregCallId: row.treg_call_id, providerCostMicros: row.provider_cost_micros }] : []))
}

// The paid call a generation still running was recorded under, by the id Treg gave it.
export async function findPaidCall(workspaceId: number, tregCallId: string): Promise<PendingPaidCall | null> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'paid_data_events', ['capability', 'outcome', 'provider_cost_micros'] as const, { workspace_id: workspaceId, treg_call_id: tregCallId })
    return data ? { capability: data.capability, outcome: data.outcome, providerCostMicros: data.provider_cost_micros } : null
}

// A generation that finished after the call that started it: only the poll that moves its row out
// of `pending` bills it, so two polls racing on the same task never bill it twice. True when this one did.
export async function settlePaidCall(workspaceId: number, tregCallId: string, outcome: 'ok' | 'miss' | 'error', micros: number): Promise<boolean> {
    const supabase = createServiceRoleClient()
    const billed = outcome === 'ok' ? micros : 0
    const { data, error } = await supabase
        .from('paid_data_events')
        .update<Database['public']['Tables']['paid_data_events']['Update']>({ outcome, billed_micros: billed, ...(outcome === 'ok' ? {} : { provider_cost_micros: 0 }) })
        .eq('workspace_id', workspaceId)
        .eq('treg_call_id', tregCallId)
        .eq('outcome', 'pending')
        .select('id')
    if (error) console.error('[credit] failed to settle a paid generation', workspaceId, tregCallId, error.message)
    if (!data?.length) return false
    // The row is settled whatever happens next: a debit that fails here is logged, never retried by
    // a later poll, which would find the row out of `pending`.
    const debit = billed ? await consumeRerunCredit(workspaceId, billed) : null
    if (debit) console.error(debit.message, { tregCallId })
    return true
}
