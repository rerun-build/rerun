import 'server-only'

import { captureServer, deterministicUuid } from '@rerun/analytics/server'
import { RERUN_CONNECTION_ID, type VaultItemSummary } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { isSubscriptionEntitled } from '@rerun/cloud/billing'
import { extendTrial, subscriptionHasCard } from '@rerun/cloud/billing.server'
import { listConnections, listSchedules, supportsVault } from '@/lib/engine/client'
import { listVaultItems } from '@/lib/engine/vault-client'
import { GETTING_STARTED_EVENT_STEP, type EngineConnection, type EngineCreatedEvent } from '@/lib/engine/types'
import { DAYS_PER_STEP, GETTING_STARTED_ITEMS, isRewardedStep, REWARDED_STEPS, rewardItemOf, rewardsOf, type GettingStartedItem, type GettingStartedRewards, type GettingStartedStepId, type RewardedStepId } from '@/lib/onboarding/getting-started'
import { grantableTrialDays } from '@/lib/onboarding/trial-extension'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { countWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import { selectCount, selectMany, selectSingle } from '@/supabase/supabase-helpers'
import { resolveWorkspaceOwner } from './workspace-owner.service'
import { findWorkspaceEngine } from './workspace-engine.service'

// The board's getting-started checklist. A step is written where the thing is born: Postgres
// triggers for agents and invitations, the engine webhook for AI connections and schedules, the
// card form and the Stripe webhook for the payment method. What is left here is writing those
// rows, reporting them to analytics, catching up on what happened before any of them existed, and
// granting a trial day for each rewarded step.

type GettingStartedInsert = Database['public']['Tables']['workspace_getting_started']['Insert']
type GettingStartedUpdate = Database['public']['Tables']['workspace_getting_started']['Update']
type ServiceRoleClient = ReturnType<typeof createServiceRoleClient>

// The catch-up runs on the board's first paint: a machine or a Stripe call that does not answer
// fast is read as "not yet", not waited for.
const ENGINE_CHECK_TIMEOUT_MS = 4000

// Every step a workspace does, reported to analytics: the claims of trial days and "Hide" are not steps.
const STEP_IDS = new Set<string>(GETTING_STARTED_ITEMS.filter(item => item !== 'dismissed' && !item.startsWith('reward')))

export async function readGettingStartedItems(supabase: ServiceRoleClient, workspaceId: number): Promise<Set<GettingStartedItem>> {
    const { data } = await selectMany(supabase, 'workspace_getting_started', ['item'] as const, { workspace_id: workspaceId })
    return new Set((data ?? []).map(row => row.item as GettingStartedItem))
}

export async function markGettingStarted(supabase: ServiceRoleClient, workspaceId: number, items: GettingStartedItem[]): Promise<void> {
    if (!items.length) return
    const rows = items.map(item => ({ workspace_id: workspaceId, item }))
    const { error } = await supabase.from('workspace_getting_started').upsert<GettingStartedInsert>(rows, { onConflict: 'workspace_id,item', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
    await reportGettingStartedSteps(supabase, workspaceId)
    // The trial day a step wins is added where the step lands (the engine's webhook, an app or the
    // Vault connected), not only when a board shows the list: a hidden list, or a step done from the
    // phone, earns it too. Each day is claimed by its own row, so the list's own sync adds it once.
    if (items.some(isRewardedStep)) {
        await grantGettingStartedRewards(supabase, workspaceId, await readGettingStartedItems(supabase, workspaceId)).catch(err => console.error('[getting started] trial day not granted', err))
    }
}

/**
 * Tells analytics about every step not told yet, whoever wrote its row: this service, or a trigger
 * that has no way to. The update is the claim, so two tabs loading the board report a step once,
 * and the event is dated from when the step was done, not from when someone next opened the board.
 */
export async function reportGettingStartedSteps(supabase: ServiceRoleClient, workspaceId: number): Promise<void> {
    try {
        const { data, error } = await supabase
            .from('workspace_getting_started')
            .update<GettingStartedUpdate>({ reported_at: new Date().toISOString() })
            .eq('workspace_id', workspaceId)
            .in('item', [...STEP_IDS])
            .is('reported_at', null)
            .select('item, done_at')
        if (error) throw new Error(error.message)
        if (!data?.length) return

        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        for (const row of data) {
            await captureServer(owner.email, 'getting_started_step_completed', { step: row.item }, { uuid: deterministicUuid(`getting_started:${workspaceId}:${row.item}`), timestamp: new Date(row.done_at), workspaceId })
        }
    } catch (err) {
        console.error('[getting started] step capture failed', err)
    }
}

/**
 * A step passed rather than done counts as done for the list, and wins no trial day: the day of the
 * invitation goes to a workspace that invited someone (`hasInvitedSomeone`). Its row is written
 * already reported, so analytics hears of a skip and never of a completion; a second click writes
 * nothing and tells nobody.
 */
export async function skipGettingStartedStep(supabase: ServiceRoleClient, workspaceId: number, step: GettingStartedStepId): Promise<void> {
    const { data, error } = await supabase
        .from('workspace_getting_started')
        .upsert<GettingStartedInsert>({ workspace_id: workspaceId, item: step, reported_at: new Date().toISOString() }, { onConflict: 'workspace_id,item', ignoreDuplicates: true })
        .select('item')
    if (error) throw new Error(error.message)
    if (!data?.length) return

    try {
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (owner) await captureServer(owner.email, 'getting_started_step_skipped', { step }, { uuid: deterministicUuid(`getting_started_skipped:${workspaceId}:${step}`), workspaceId })
    } catch (err) {
        console.error('[getting started] skip capture failed', err)
    }
}

export async function restoreGettingStarted(supabase: ServiceRoleClient, workspaceId: number): Promise<void> {
    const { error } = await supabase.from('workspace_getting_started').delete().eq('workspace_id', workspaceId).eq('item', 'dismissed')
    if (error) throw new Error(error.message)
}

// A work tool connected to a coworker: an app of the Vault, LinkedIn or WhatsApp, Slack. Best effort,
// like the analytics around it: the connection it follows is done whatever happens here.
export function markWorkToolConnected(workspaceId: number): void {
    markGettingStarted(createServiceRoleClient(), workspaceId, ['work_tool']).catch(err => console.warn('[getting started] work tool step not written', err))
}

// A teammate invited. A trigger ticks the step with the invitation's row, and has no way to add the
// trial day it wins: said here, the day comes whether the invitation was sent from the web, by the
// Chief of Staff or from a phone, without waiting for a board to load.
export function markTeammateInvited(workspaceId: number): void {
    markGettingStarted(createServiceRoleClient(), workspaceId, ['invite']).catch(err => console.warn('[getting started] invite step not written', err))
}

/** The engine webhook's side: `token` is the box's RERUN_API_KEY, which names its workspace. */
export async function recordGettingStartedEvent(workspaceId: number, event: EngineCreatedEvent['event']): Promise<void> {
    const step = GETTING_STARTED_EVENT_STEP[event]
    if (step) await markGettingStarted(createServiceRoleClient(), workspaceId, [step])
}

/** Best effort: the card is on file either way, and the next board load catches up on a miss. */
export async function markPaymentMethodAdded(workspaceId: number): Promise<void> {
    try {
        await markGettingStarted(createServiceRoleClient(), workspaceId, ['payment_method'])
    } catch (err) {
        console.error('[getting started] payment method step failed', err)
    }
}

async function hasOwnProvider(conn: EngineConnection): Promise<boolean> {
    const { connections } = await listConnections(conn, { signal: AbortSignal.timeout(ENGINE_CHECK_TIMEOUT_MS) })
    return connections.some(connection => connection.id !== RERUN_CONNECTION_ID && connection.connected)
}

async function hasSchedule(supabase: ServiceRoleClient, conn: EngineConnection, workspaceId: number): Promise<boolean> {
    const { data: agents } = await selectMany(supabase, 'agents', ['engine_agent_id'] as const, { workspace_id: workspaceId, kind: 'coworker', engine_agent_id: { notNull: true } })
    const engineAgentIds = (agents ?? []).flatMap(agent => (agent.engine_agent_id ? [agent.engine_agent_id] : []))
    const lists = await Promise.all(engineAgentIds.map(id => listSchedules(conn, id, { signal: AbortSignal.timeout(ENGINE_CHECK_TIMEOUT_MS) }).catch(() => [])))
    return lists.some(list => list.length > 0)
}

// The rule of an install (services.service.ts, recordInstalled): something was typed or signed in
// for it. An app that asks for nothing is `active` from the start, and is no tool connected.
function isConnectedTool(item: VaultItemSummary): boolean {
    if (item.status !== 'active') return false
    const typed = item.envKeys.length > 0 || Object.values(item.config).some(value => value.trim() !== '')
    return typed || item.tokens.length > 0 || !!item.managed || !!item.composio || !!item.app
}

async function hasConnectedVaultApp(conn: EngineConnection): Promise<boolean> {
    if (!(await supportsVault(conn))) return false
    const items = await listVaultItems(conn, undefined, { signal: AbortSignal.timeout(ENGINE_CHECK_TIMEOUT_MS) })
    return items.some(isConnectedTool)
}

/**
 * What lives on the machine and happened before it could tell the hub: a box that has not taken
 * the update yet, or a provider plugged in (an app of the Vault connected) before the checklist
 * counted it. Anything that fails reads as not done; the next board load asks again.
 */
export async function catchUpEngineSteps(supabase: ServiceRoleClient, workspaceId: number, items: ReadonlySet<GettingStartedItem>): Promise<GettingStartedItem[]> {
    const wantsProvider = !items.has('ai_provider')
    const wantsSchedule = !items.has('schedule')
    const wantsWorkTool = !items.has('work_tool')
    if (!wantsProvider && !wantsSchedule && !wantsWorkTool) return []

    const engine = await findWorkspaceEngine(workspaceId)
    if (!engine) return []

    const [provider, schedule, workTool] = await Promise.all([
        wantsProvider ? hasOwnProvider(engine.conn).catch(() => false) : false,
        wantsSchedule ? hasSchedule(supabase, engine.conn, workspaceId).catch(() => false) : false,
        wantsWorkTool ? hasConnectedVaultApp(engine.conn).catch(() => false) : false,
    ])
    const found: GettingStartedItem[] = []
    if (provider) found.push('ai_provider')
    if (schedule) found.push('schedule')
    if (workTool) found.push('work_tool')
    return found
}

/**
 * A card put on file anywhere but the checklist's form: a trial started through the card Checkout,
 * or a card added from the billing portal. A plan that is paid, or entitled without Stripe behind
 * it, has nothing left to add. Anything that fails reads as not done.
 */
export async function catchUpPaymentMethod(supabase: ServiceRoleClient, workspaceId: number, items: ReadonlySet<GettingStartedItem>): Promise<GettingStartedItem[]> {
    if (items.has('payment_method')) return []

    const { data: workspace } = await selectSingle(supabase, 'workspaces', ['subscription_status', 'stripe_subscription_id'] as const, { id: workspaceId })
    if (!workspace || !isSubscriptionEntitled(workspace.subscription_status)) return []
    if (workspace.subscription_status !== 'trialing') return ['payment_method']
    if (!workspace.stripe_subscription_id) return []

    try {
        return (await subscriptionHasCard(workspace.stripe_subscription_id, ENGINE_CHECK_TIMEOUT_MS)) ? ['payment_method'] : []
    } catch {
        return []
    }
}

const STEP_KEYS: Record<RewardedStepId, string> = { ai_provider: 'ai', work_tool: 'tool', invite: 'invite' }

const DAY_MS = 24 * 60 * 60_000

/**
 * Adds a trial day for each rewarded step that is done and has not had its day, while a trial runs
 * and under the ceiling every extension shares. Each day is claimed by its row before Stripe is
 * called, with its own idempotency key, so two tabs add it once; a failed call releases the claim
 * for the next attempt. Answers what the list shows for each step's day.
 */
export async function grantGettingStartedRewards(supabase: ServiceRoleClient, workspaceId: number, items: Set<GettingStartedItem>): Promise<GettingStartedRewards> {
    const { data: workspace } = await selectSingle(supabase, 'workspaces', ['subscription_status', 'stripe_subscription_id', 'trial_started_at', 'trial_ends_at'] as const, { id: workspaceId })
    const subscriptionId = workspace?.subscription_status === 'trialing' ? workspace.stripe_subscription_id : null
    const startedAt = workspace?.trial_started_at ? new Date(workspace.trial_started_at) : null
    let endsAt = workspace?.trial_ends_at ? new Date(workspace.trial_ends_at) : null

    if (subscriptionId && !items.has('reward')) {
        for (const step of REWARDED_STEPS) {
            if (!items.has(step) || items.has(rewardItemOf(step))) continue
            if (step === 'invite' && !(await hasInvitedSomeone(supabase, workspaceId))) continue
            if (grantableTrialDays({ startedAt, endsAt }, DAYS_PER_STEP) < DAYS_PER_STEP) break
            if (!(await grantStepDay(supabase, workspaceId, subscriptionId, step))) continue
            items.add(rewardItemOf(step))
            if (endsAt) endsAt = new Date(endsAt.getTime() + DAYS_PER_STEP * DAY_MS)
        }
    }

    return rewardsOf(items, { running: !!subscriptionId, room: grantableTrialDays({ startedAt, endsAt }, REWARDED_STEPS.length * DAYS_PER_STEP) })
}

// "Skip" ticks the invitation step of someone who works alone, with nobody invited behind it.
async function hasInvitedSomeone(supabase: ServiceRoleClient, workspaceId: number): Promise<boolean> {
    const [{ data: invitations }, { data: members }] = await Promise.all([selectCount(supabase, 'workspace_invitations', { workspace_id: workspaceId }), countWorkspaceMembers(supabase, { workspace_id: workspaceId })])
    return (invitations ?? 0) > 0 || (members ?? 0) > 1
}

async function grantStepDay(supabase: ServiceRoleClient, workspaceId: number, subscriptionId: string, step: RewardedStepId): Promise<boolean> {
    const item = rewardItemOf(step)
    const { error: claimError } = await supabase.from('workspace_getting_started').insert<GettingStartedInsert>({ workspace_id: workspaceId, item })
    if (claimError) return false

    const release = () => supabase.from('workspace_getting_started').delete().eq('workspace_id', workspaceId).eq('item', item)
    try {
        if (!(await extendTrial(workspaceId, subscriptionId, DAYS_PER_STEP, `getting-started-ws-${workspaceId}-${STEP_KEYS[step]}`))) {
            await release()
            return false
        }
    } catch (err) {
        console.error('[getting started] trial extension failed', err)
        await release()
        return false
    }

    try {
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (owner) await captureServer(owner.email, 'trial_extended', { days: DAYS_PER_STEP, source: 'getting_started', step }, { uuid: deterministicUuid(`trial_extended:getting_started:${workspaceId}:${step}`), workspaceId })
    } catch (err) {
        console.error('[getting started] reward capture failed', err)
    }
    return true
}
