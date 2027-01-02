import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { currencyOf, reportBestEffortFailure, type Currency } from '@rerun/contracts'
import { after } from 'next/server'

import type { Database } from '@/app/api/database.types'
import { autoTopUpOf, seatsAfterTopUp, topsUpAt, type AutoTopUpChange, type AutoTopUpRule } from '@/ee/lib/billing/auto-top-up'
import { isPlanNotStarted, isUnpaidTrial, organizationBillingStatus } from '@/ee/lib/billing/white-label'
import { noticeAutoTopUpBought, noticeAutoTopUpLimit, noticeAutoTopUpRefused } from '@/ee/services/organization-billing-notices.service'
import { countActiveWorkspaces } from '@/ee/services/organization-context.service'
import { fitScheduledCut, monthlyCentsAt, raiseSeats, readBillingRow, refreshSeats, requireEditableSeats, requireSellableSeats, withSeatsLock, type BillingRow, type EditableSeats } from '@/ee/services/organization-seats.service'
import { AppError } from '@/lib/i18n/action-error'

// The rule that buys client workspaces before an organization runs out. It looks after every workspace
// opened, and once more before one is refused for lack of room: a burst of creations never stops on a
// place the rule was about to buy. It never lowers anything.

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']

// Nothing is bought during the trial, on a payment to settle, for an organization that is leaving, nor for one
// whose places are prorated.
function buysAlone(row: BillingRow): boolean {
    if (row.billing !== 'stripe' || row.prorated_seats || row.status !== 'active' || !row.auto_top_up_enabled || row.auto_top_up_paused_at || isUnpaidTrial(row)) return false
    return organizationBillingStatus(row) === 'active'
}

type Purchase = { seats: number; added: number; chargedCents: number; monthlyCents: number | null; currency: Currency }

// One batch when no more than the threshold are left. A refusal pauses the rule until an owner resumes
// it. Anything else that fails is logged, and the next workspace opened tries again.
async function topUp(supabase: Client, organizationId: string): Promise<void> {
    const [before, activeBefore] = await Promise.all([readBillingRow(supabase, organizationId), countActiveWorkspaces(supabase, organizationId)])
    if (!buysAlone(before)) return
    const rule = autoTopUpOf(before, before.max_workspaces)
    if (before.max_workspaces - activeBefore > rule.threshold) return
    if (before.max_workspaces >= rule.max) return tellLimit(supabase, before, rule.max)

    let refused = false
    let purchase: Purchase | null = null
    try {
        purchase = await withSeatsLock(supabase, organizationId, () => buyBatch(supabase, organizationId))
    } catch (err) {
        refused = err instanceof AppError && (err.code === 'chargeRefused' || err.code === 'organizationSeatsConfirm')
        if (!refused) return reportBestEffortFailure(err, 'organizations.auto-top-up', { organizationId })
    }
    if (refused && (await pause(supabase, organizationId))) await noticeAutoTopUpRefused(supabase, organizationId)
    if (purchase) await noticeAutoTopUpBought(supabase, organizationId, purchase)
}

// Everything is read again under the lock: the purchase before this one may have made the room.
async function buyBatch(supabase: Client, organizationId: string): Promise<Purchase | null> {
    const row = await readBillingRow(supabase, organizationId)
    if (!buysAlone(row)) return null
    const editable = await requireEditableSeats(supabase, organizationId)
    const rule = autoTopUpOf(row, editable.seats)
    return topsUpAt(rule, editable.seats, editable.activeWorkspaces) ? purchaseBatch(supabase, editable, rule) : null
}

async function purchaseBatch(supabase: Client, editable: EditableSeats, rule: AutoTopUpRule): Promise<Purchase> {
    const organizationId = editable.row.id
    const seats = seatsAfterTopUp(rule, editable.seats)
    const { chargedCents } = await raiseSeats(editable, seats, 'offSession')
    await refreshSeats(supabase, editable)
    // The card is charged: a price that cannot be read only leaves the email without its monthly line.
    const monthlyCents = await monthlyCentsAt(supabase, organizationId, editable, seats).catch(err => {
        reportBestEffortFailure(err, 'organizations.auto-top-up-price', { organizationId })
        return null
    })
    return { seats, added: seats - editable.seats, chargedCents, monthlyCents, currency: currencyOf(editable.subscription.currency) }
}

async function pause(supabase: Client, organizationId: string): Promise<boolean> {
    const { data, error } = await supabase.from('organizations').update<OrganizationUpdate>({ auto_top_up_paused_at: new Date().toISOString() }).eq('id', organizationId).is('auto_top_up_paused_at', null).select('id')
    if (error) throw new Error(error.message)
    return !!data?.length
}

// Once per ceiling reached: a new rule or another count clears the mark.
async function tellLimit(supabase: Client, row: BillingRow, max: number): Promise<void> {
    if (row.auto_top_up_limit_noticed_at) return
    const { data, error } = await supabase.from('organizations').update<OrganizationUpdate>({ auto_top_up_limit_noticed_at: new Date().toISOString() }).eq('id', row.id).is('auto_top_up_limit_noticed_at', null).select('id')
    if (error) throw new Error(error.message)
    if (data?.length) await noticeAutoTopUpLimit(supabase, row.id, max)
}

// --- What opening a workspace asks ----------------------------------------------------------------

// `counted`: the workspace is already among the active ones, so it only has to fit.
export async function assertRoomForWorkspace(supabase: Client, organizationId: string, { counted = false }: { counted?: boolean } = {}): Promise<void> {
    if (await hasRoom(supabase, organizationId, counted)) return
    await topUp(supabase, organizationId).catch(err => reportBestEffortFailure(err, 'organizations.auto-top-up', { organizationId }))
    if (await hasRoom(supabase, organizationId, counted)) return
    const row = await readBillingRow(supabase, organizationId)
    if (isPlanNotStarted(row)) throw new AppError('organizationPlanNotStarted')
    throw new AppError('organizationWorkspaceLimit', { max: row.max_workspaces })
}

// Prorated, a workspace is paid for after it opened: none opens on a payment to settle.
async function hasRoom(supabase: Client, organizationId: string, counted: boolean): Promise<boolean> {
    const [row, active] = await Promise.all([readBillingRow(supabase, organizationId), countActiveWorkspaces(supabase, organizationId)])
    if (row.prorated_seats && organizationBillingStatus(row) === 'past_due') throw new AppError('organizationSubscriptionNotActive')
    return active + (counted ? 0 : 1) <= row.max_workspaces
}

// After a workspace opened, once its answer has left: a scheduled cut follows the workspaces that run,
// and the next ones are bought ahead.
export function settlePlacesLater(supabase: Client, organizationId: string): void {
    const settle = async () => {
        try {
            await fitScheduledCut(supabase, organizationId)
            await topUp(supabase, organizationId)
        } catch (err) {
            reportBestEffortFailure(err, 'organizations.settle-places', { organizationId })
        }
    }
    try {
        after(settle)
    } catch {
        // Out of a request (a script, a task), there is no answer to wait for.
        void settle()
    }
}

// --- The rule -------------------------------------------------------------------------------------

// Turned on, resumed or changed with too few places left, it buys the first batch at once, and tells the
// owners like any other purchase: refused, the rule stays as it was. Turned off, it keeps the rule for the
// next time and buys nothing. Answers what was charged.
export async function saveAutoTopUp(supabase: Client, organizationId: string, { enabled, ...rule }: AutoTopUpChange): Promise<number> {
    const columns = { auto_top_up_threshold: rule.threshold, auto_top_up_batch: rule.batch, auto_top_up_max: rule.max, auto_top_up_paused_at: null }
    if (!enabled) {
        await writeRule(supabase, organizationId, { ...columns, auto_top_up_enabled: false })
        return 0
    }
    const purchase = await withSeatsLock(supabase, organizationId, async () => {
        const editable = await requireSellableSeats(supabase, organizationId)
        if (editable.subscription.status === 'trialing') throw new AppError('organizationTrialRunning')
        const bought = topsUpAt(rule, editable.seats, editable.activeWorkspaces) ? await purchaseBatch(supabase, editable, rule) : null
        await writeRule(supabase, organizationId, { ...columns, auto_top_up_enabled: true, auto_top_up_limit_noticed_at: null })
        return bought
    })
    if (!purchase) return 0
    await noticeAutoTopUpBought(supabase, organizationId, purchase).catch(err => reportBestEffortFailure(err, 'organizations.auto-top-up-notice', { organizationId }))
    return purchase.chargedCents
}

async function writeRule(supabase: Client, organizationId: string, columns: OrganizationUpdate): Promise<void> {
    const { data, error } = await supabase.from('organizations').update<OrganizationUpdate>(columns).eq('id', organizationId).eq('billing', 'stripe').eq('prorated_seats', false).select('id')
    if (error) throw new Error(error.message)
    if (!data?.length) throw new AppError('organizationBillingManual')
}
