import { vi } from 'vitest'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { memoryDatabase, type MemoryRow } from '@/ee/test/memory-database'
import { TEST_APPLE_CONFIG } from '@/ee/test/apple-payloads'

// What every test of the store billing services stands on: a database in memory, the stores' clients
// and the collaborators past the workspace write mocked, Apple's verifiers trusting the test chain.
// Imported before the services, so its mocks apply to them.

const m = vi.hoisted(() => ({
    db: null as ReturnType<typeof import('@/ee/test/memory-database').memoryDatabase> | null,
    reconcileAgentActivation: vi.fn(),
    wakePlanLimitedAgents: vi.fn(),
    requestAgentActivationSync: vi.fn(),
    markPaymentMethodAdded: vi.fn(),
    sendTrialStartedReceipt: vi.fn(),
    syncWorkspaceAppSlots: vi.fn(),
    reportStoreSubscriptionTransition: vi.fn(),
    requestBoxRestore: vi.fn(),
    applyMachineSize: vi.fn(),
    fetchGoogleSubscription: vi.fn(),
    acknowledgeGoogleSubscription: vi.fn(),
    fetchGoogleProduct: vi.fn(),
    consumeGoogleProduct: vi.fn(),
    retrieveStripeSubscription: vi.fn(),
    storeWebCheckoutAllowed: vi.fn(),
    getWorkspaceBudget: vi.fn(),
    startCardlessTrialFor: vi.fn(),
    sendPaymentFailedNotice: vi.fn(),
}))
export { m }

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => m.db?.client }))
vi.mock('@/app/api/_services/agent-activation.service', () => ({ reconcileAgentActivation: m.reconcileAgentActivation, wakePlanLimitedAgents: m.wakePlanLimitedAgents }))
vi.mock('@/app/api/_services/getting-started.service', () => ({ markPaymentMethodAdded: m.markPaymentMethodAdded }))
vi.mock('@/trigger/sync-agent-activation', () => ({ requestAgentActivationSync: m.requestAgentActivationSync }))
vi.mock('@/ee/lib/lifecycle/trial-receipt', () => ({ sendTrialStartedReceipt: m.sendTrialStartedReceipt }))
vi.mock('@/lib/apps/slots-sync', () => ({ syncWorkspaceAppSlots: m.syncWorkspaceAppSlots }))
vi.mock('@/ee/services/billing-analytics.service', () => ({ reportStoreSubscriptionTransition: m.reportStoreSubscriptionTransition }))
vi.mock('@/ee/services/rerunBudget.service', () => ({ getWorkspaceBudget: m.getWorkspaceBudget, remainingMicros: ({ budgetMicros, usedMicros, topupMicros }: { budgetMicros: number; usedMicros: number; topupMicros: number }) => Math.max(budgetMicros - usedMicros, 0) + topupMicros }))
vi.mock('@/ee/services/billing/checkout', () => ({ startCardlessTrialFor: m.startCardlessTrialFor }))
vi.mock('@/ee/lib/lifecycle/payment-failed-notice', () => ({ sendPaymentFailedNotice: m.sendPaymentFailedNotice }))
vi.mock('@rerun/cloud/engines', () => ({ requestBoxRestore: m.requestBoxRestore, applyMachineSize: m.applyMachineSize }))
// Rerun Cloud's answer, so the suite runs the same with and without cloud/.
vi.mock('@rerun/cloud/billing', () => ({ BILLING_ENABLED: true }))
vi.mock('@/ee/lib/billing/store/web-checkout', () => ({ storeWebCheckoutAllowed: m.storeWebCheckoutAllowed }))
vi.mock('@/ee/lib/billing/google/client', () => ({
    fetchGoogleSubscription: m.fetchGoogleSubscription,
    acknowledgeGoogleSubscription: m.acknowledgeGoogleSubscription,
    fetchGoogleProduct: m.fetchGoogleProduct,
    consumeGoogleProduct: m.consumeGoogleProduct,
}))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: { subscriptions: { retrieve: m.retrieveStripeSubscription } } }))
// The production verifiers trust Apple's root; these trust the test chain the payloads are signed with.
vi.mock('@/ee/lib/billing/apple/verify', async importOriginal => {
    const actual = await importOriginal<typeof import('@/ee/lib/billing/apple/verify')>()
    const { TEST_APPLE_VERIFIER_OPTIONS: options } = await import('@/ee/test/apple-signing')
    return {
        ...actual,
        verifyAppleTransaction: (config: never, jws: string) => actual.verifyAppleTransaction(config, jws, options),
        verifyAppleRenewalInfo: (config: never, environment: never, jws: string) => actual.verifyAppleRenewalInfo(config, environment, jws, options),
    }
})

export const NOW = new Date('2026-12-20T10:00:00.000Z')
export const DAY = 86_400_000

export function workspace(id: number, overrides: MemoryRow = {}): MemoryRow {
    return {
        id,
        current_period_end: null,
        subscription_status: null,
        subscription_cancel_at: null,
        subscription_cancel_requested_at: null,
        first_paid_at: null,
        max_agents: 1,
        max_seats: 1,
        rerun_budget_micros: 3_500_000,
        rerun_used_micros: 0,
        rerun_topup_micros: 0,
        billing_provider: null,
        store_subscription_id: null,
        store_account_token: null,
        store_environment: null,
        store_product_id: null,
        trial_ends_at: null,
        trial_started_at: null,
        is_sandbox: false,
        plan: 'base',
        organization_id: null,
        stripe_subscription_id: null,
        stripe_addons_subscription_id: null,
        stripe_price_id: null,
        payment_failed_at: null,
        machine_size: 'small',
        storage_packs: 0,
        ...overrides,
    }
}

// The two RPCs of the credit bought once, as their SQL does: one grant per key, a refund takes back
// what was not taken yet.
function creditRpc(table: string, args: Record<string, unknown>, rows: (name: string) => MemoryRow[]) {
    if (table === 'rpc:grant_rerun_credit_purchase') {
        const purchases = rows('rerun_credit_purchases')
        if (purchases.some(row => row.stripe_ref === args.p_stripe_ref)) return { data: false }
        purchases.push({ workspace_id: args.p_workspace_id, stripe_ref: args.p_stripe_ref, packs: args.p_packs, micros: args.p_micros, refunded_micros: 0 })
        const target = rows('workspaces').find(row => row.id === args.p_workspace_id)
        if (target) target.rerun_topup_micros = (target.rerun_topup_micros as number) + (args.p_micros as number)
        return { data: true }
    }
    if (table === 'rpc:revoke_rerun_credit_purchase') {
        const purchase = rows('rerun_credit_purchases').find(row => row.stripe_ref === args.p_stripe_ref)
        if (!purchase) return { data: 0 }
        const taken = Math.min(args.p_refunded_micros as number, purchase.micros as number) - (purchase.refunded_micros as number)
        if (taken <= 0) return { data: 0 }
        purchase.refunded_micros = (purchase.refunded_micros as number) + taken
        const target = rows('workspaces').find(row => row.id === purchase.workspace_id)
        if (target) target.rerun_topup_micros = Math.max((target.rerun_topup_micros as number) - taken, 0)
        return { data: taken }
    }
    return undefined
}

export function useStoreDb(...workspaces: MemoryRow[]) {
    const tables: Record<string, MemoryRow[]> = { workspaces, store_purchases: [], rerun_credit_purchases: [], workspace_apps: [] }
    const db = memoryDatabase(tables, {
        unique: { workspaces: [['store_subscription_id'], ['store_account_token']], store_purchases: [['provider', 'purchase_id']] },
        before: (table, calls) => (table.startsWith('rpc:') ? creditRpc(table, calls[0].args[1] as Record<string, unknown>, name => (tables[name] ??= [])) : undefined),
    })
    m.db = db
    return db
}

export const row = (id: number) => m.db!.rows('workspaces').find(candidate => candidate.id === id)!

export const purchases = () => m.db!.rows('store_purchases')

export function adminOf(id: number, role: 'admin' | 'member' = 'admin'): WorkspaceContext {
    return { workspace: { id }, role, userId: 'user-1' } as unknown as WorkspaceContext
}

export function resetStoreMocks() {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    vi.stubEnv('APPLE_IAP_BUNDLE_ID', TEST_APPLE_CONFIG.bundleId)
    vi.stubEnv('APPLE_APP_APPLE_ID', String(TEST_APPLE_CONFIG.appAppleId))
    vi.stubEnv('APPLE_IAP_ACCEPT_XCODE', '')
    // The tests buy in the Sandbox, as on staging; the production rule has its own test below.
    vi.stubEnv('STORE_SANDBOX_GRANTS', 'all')
    vi.stubEnv('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', JSON.stringify({ client_email: 'hub@rerun-test.iam.gserviceaccount.com', private_key: 'test' }))
    m.reconcileAgentActivation.mockResolvedValue([])
    m.wakePlanLimitedAgents.mockResolvedValue({ woken: ['agent-4'], active: [] })
    m.storeWebCheckoutAllowed.mockReturnValue(false)
    m.getWorkspaceBudget.mockResolvedValue({ budgetMicros: 0, usedMicros: 0, topupMicros: 3_500_000 })
}
