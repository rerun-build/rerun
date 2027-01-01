import 'server-only'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { contextCan } from '@/app/api/_auth/permissions'
import { clientBuysInStore } from '@/app/api/v1/_lib/legacy-client'
import { isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { creditsFromMicros, parseMachineSize, rerunCreditTotalMicros } from '@/ee/lib/billing/plans'
import { storePlanInterval, storeProductIds, storeSells } from '@/ee/lib/billing/store/catalog'
import { storeWebCheckoutAllowed } from '@/ee/lib/billing/store/web-checkout'
import { isYearlyBasePriceId } from '@/ee/lib/billing/stripe'
import { getWorkspaceBudget, remainingMicros } from '@/ee/services/rerunBudget.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { isStoreProvider, notSoldStoreBilling, storeProduct, type BillingProvider, type StoreBilling, type StoreOfferUnavailableReason, type StoreProvider } from '@rerun/contracts'
import { creditRefusal, loadStoreWorkspace, mintAccountToken, planConflict, planUnavailable, productRefusal, type StoreWorkspace } from './workspace'

function planOfferRefusal(ctx: WorkspaceContext, workspace: StoreWorkspace, provider: StoreProvider, sold: boolean): StoreOfferUnavailableReason | null {
    if (!sold) return 'not_sold'
    const unavailable = planUnavailable(workspace)
    if (unavailable) return unavailable
    if (!contextCan(ctx, 'workspace.billing')) return 'member'
    if (isSubscriptionEntitled(workspace.subscription_status) && workspace.billing_provider === provider) return 'subscribed'
    return planConflict(workspace, provider, null)
}

function productIdsFor(workspace: StoreWorkspace, { withPlan }: { withPlan: boolean }): string[] {
    return storeProductIds({ withPlan }).filter(id => {
        const product = storeProduct(id)
        return !!product && (product.kind === 'plan' || !productRefusal(workspace, product))
    })
}

function billedBy(workspace: StoreWorkspace): BillingProvider | null {
    if (!isSubscriptionEntitled(workspace.subscription_status)) return null
    if (workspace.billing_provider === 'stripe' || isStoreProvider(workspace.billing_provider)) return workspace.billing_provider
    return workspace.stripe_subscription_id ? 'stripe' : null
}

async function heldSlots(workspaceId: number): Promise<{ linkedinSlots: number; whatsappSlots: number }> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'workspace_apps', ['app_slug', 'slots'] as const, { workspace_id: workspaceId })
    if (error) throw new Error(`Could not read the app slots of workspace ${workspaceId}: ${error.message}`)
    const slotsOf = (slug: string) => data?.find(app => app.app_slug === slug)?.slots ?? 0
    return { linkedinSlots: slotsOf('linkedin'), whatsappSlots: slotsOf('whatsapp') }
}

function planHeld(workspace: StoreWorkspace, provider: StoreProvider): string[] {
    const billedHere = workspace.billing_provider === provider && isSubscriptionEntitled(workspace.subscription_status)
    return billedHere && workspace.store_product_id ? [workspace.store_product_id] : []
}

// The products this store bills the workspace now: its options still running, and the plan when the
// store bills it.
async function storeProductsHeld(workspace: StoreWorkspace, provider: StoreProvider, now: Date): Promise<string[]> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'store_purchases', ['product_id', 'kind', 'expires_at'] as const, { workspace_id: workspace.id, provider, revoked_at: { isNull: true } })
    if (error) throw new Error(`Could not read the store purchases of workspace ${workspace.id}: ${error.message}`)
    const options = (data ?? []).filter(row => row.kind !== 'credit' && !!row.expires_at && Date.parse(row.expires_at) > now.getTime()).map(row => row.product_id)
    return [...planHeld(workspace, provider), ...options]
}

// GET /api/v1/billing/store: what the app may sell this workspace through the store it was installed
// from, and what it already holds. Open to every member, so the app can tell a member to ask an admin;
// only an admin of billing gets the token every purchase carries.
export async function getStoreBilling(req: Request, ctx: WorkspaceContext, provider: StoreProvider, now = new Date()): Promise<StoreBilling> {
    const sold = BILLING_ENABLED && storeSells(provider) && clientBuysInStore(req)
    const row = BILLING_ENABLED ? await loadStoreWorkspace({ id: ctx.workspace.id }) : null
    if (!row) return notSoldStoreBilling(provider)

    const refusal = planOfferRefusal(ctx, row, provider, sold)
    const buys = sold && contextCan(ctx, 'workspace.billing') && !creditRefusal(row)
    const entitled = isSubscriptionEntitled(row.subscription_status)
    const storeBilled = isStoreProvider(row.billing_provider) && entitled
    // Restore purchases only knows the products listed here: a subscriber keeps the plan it holds.
    const restorable = refusal === 'subscribed' ? planHeld(row, provider) : []
    const [budget, slots, storeProducts] = await Promise.all([getWorkspaceBudget(row.id), heldSlots(row.id), storeProductsHeld(row, provider, now)])

    return {
        provider,
        sold,
        accountToken: buys ? (row.store_account_token ?? (await mintAccountToken(row.id))) : null,
        productIds: sold ? [...restorable, ...productIdsFor(row, { withPlan: !refusal })] : [],
        plan: {
            offer: refusal ? 'none' : row.trial_ends_at ? 'buy' : 'trial',
            reason: refusal,
            billedBy: billedBy(row),
            status: row.subscription_status,
            interval: !entitled ? null : storeBilled ? storePlanInterval(row.store_product_id) : isYearlyBasePriceId(row.stripe_price_id) ? 'yearly' : 'monthly',
            trialEndsAt: row.trial_ends_at,
            renewsAt: entitled && !row.subscription_cancel_at ? row.current_period_end : null,
            cancelAt: row.subscription_cancel_at,
        },
        credits: budget ? creditsFromMicros(remainingMicros(budget)) : 0,
        creditTotal: budget ? creditsFromMicros(rerunCreditTotalMicros({ rerun_budget_micros: budget.budgetMicros, rerun_used_micros: budget.usedMicros, rerun_topup_micros: budget.topupMicros })) : 0,
        options: { machine: parseMachineSize(row.machine_size), storagePacks: row.storage_packs, ...slots, slackSlots: 0, telegramSlots: 0, storeProducts },
        webCheckout: sold && storeWebCheckoutAllowed(req, provider),
    }
}
