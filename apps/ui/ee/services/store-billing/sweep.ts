import 'server-only'

import { appleIapConfig, appleServerApiKey } from '@/ee/lib/billing/apple/config'
import { fetchAppleSubscription } from '@/ee/lib/billing/apple/server-api'
import type { AppleVerifierOptions } from '@/ee/lib/billing/apple/verify'
import { googlePlayConfig } from '@/ee/lib/billing/google/config'
import { isStoreOption } from '@/ee/lib/billing/store/catalog'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { STORE_SLOT_KINDS, type StoreProvider } from '@rerun/contracts'
import { applyStoreOption } from './options'
import { applyStorePlan } from './plan'
import { readAppleTransaction, readGoogleSubscription, type StoreReading } from './readings'

// A notification can be lost (an outage of ours past the store's retries) or sent to the other hub (a
// TestFlight build talks to production while sandbox notifications go to staging). Every hour the
// sweep reads the store again for every plan and every option whose period is over or ends within the
// hour, applies what it reads, and acknowledges a Google purchase left pending.
const SWEEP_HORIZON_MS = 60 * 60_000

// An option stays due for as long as its store may still collect a failed renewal (Apple retries for
// sixty days, Google holds for as long): past that, its last reading is final.
const OPTION_RETRY_MS = 60 * 86_400_000

const OPTION_KINDS = [...STORE_SLOT_KINDS, 'machine', 'storage']

export type StoreSweepResult = { considered: number; applied: number; unchanged: number; failed: string[] }

export type StoreSweepOptions = { workspaceIds?: number[]; dryRun?: boolean; fetchApple?: typeof fetchAppleSubscription; verifierOptions?: AppleVerifierOptions }

type Due = { label: string; provider: StoreProvider; subscriptionId: string; environment: string | null }

async function dueSubscriptions(providers: StoreProvider[], now: Date, workspaceIds: number[] | undefined): Promise<Due[]> {
    const horizon = new Date(now.getTime() + SWEEP_HORIZON_MS).toISOString()
    const supabase = createServiceRoleClient()
    const scope = workspaceIds?.length ? { id: workspaceIds } : {}
    const [plans, options] = await Promise.all([
        selectMany(supabase, 'workspaces', ['id', 'billing_provider', 'store_subscription_id', 'store_environment'] as const, {
            billing_provider: providers,
            store_subscription_id: { notNull: true },
            subscription_status: ['trialing', 'active', 'past_due'],
            current_period_end: { lte: horizon },
            ...scope,
        }),
        selectMany(supabase, 'store_purchases', ['workspace_id', 'provider', 'purchase_id', 'environment'] as const, {
            provider: providers,
            kind: OPTION_KINDS,
            revoked_at: { isNull: true },
            expires_at: { gte: new Date(now.getTime() - OPTION_RETRY_MS).toISOString(), lte: horizon },
            ...(workspaceIds?.length ? { workspace_id: workspaceIds } : {}),
        }),
    ])
    if (plans.error) throw new Error(`Could not read the store plans due: ${plans.error.message}`)
    if (options.error) throw new Error(`Could not read the store options due: ${options.error.message}`)
    return [
        ...(plans.data ?? []).map(row => ({ label: `workspace ${row.id}`, provider: row.billing_provider as StoreProvider, subscriptionId: row.store_subscription_id!, environment: row.store_environment })),
        ...(options.data ?? []).map(row => ({ label: `option ${row.purchase_id} of workspace ${row.workspace_id}`, provider: row.provider as StoreProvider, subscriptionId: row.purchase_id, environment: row.environment })),
    ]
}

export async function sweepStoreSubscriptions(now = new Date(), { workspaceIds, dryRun = false, fetchApple = fetchAppleSubscription, verifierOptions }: StoreSweepOptions = {}): Promise<StoreSweepResult> {
    const result: StoreSweepResult = { considered: 0, applied: 0, unchanged: 0, failed: [] }
    if (!BILLING_ENABLED) return result
    const apple = appleIapConfig()
    const appleKey = appleServerApiKey()
    const google = googlePlayConfig()
    const providers: StoreProvider[] = [...(apple && appleKey ? (['apple'] as const) : []), ...(google ? (['google'] as const) : [])]
    if (!providers.length) return result

    async function read(due: Due): Promise<StoreReading | null> {
        if (due.provider === 'google') return google ? readGoogleSubscription(google, due.subscriptionId, now) : null
        if (!apple || !appleKey) return null
        const signed = await fetchApple(apple, appleKey, due.subscriptionId, due.environment ?? 'Production')
        return signed ? readAppleTransaction(apple, signed.signedTransactionInfo, signed.signedRenewalInfo, now, verifierOptions) : null
    }

    for (const due of await dueSubscriptions(providers, now, workspaceIds)) {
        result.considered++
        try {
            const reading = await read(due)
            if (reading?.kind !== 'subscription' || !reading.state) {
                result.unchanged++
                continue
            }
            if (dryRun) {
                console.info(`[store sweep] ${due.label}: ${reading.product.id} ${reading.state.status}`)
                continue
            }
            const outcome = isStoreOption(reading.product) ? await applyStoreOption(reading.product, reading.state, now) : await applyStorePlan(reading.state, now)
            if (outcome === 'applied') {
                result.applied++
                await reading.afterApply()
            } else result.unchanged++
        } catch (err) {
            result.failed.push(`${due.label}: ${err instanceof Error ? err.message : String(err)}`)
        }
    }
    return result
}
