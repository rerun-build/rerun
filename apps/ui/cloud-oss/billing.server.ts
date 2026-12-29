import 'server-only'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { notSoldStoreBilling, type ReferralView, type StoreBilling, type StoreProvider, type StorePurchaseRequest, type StorePurchaseResult, type StoreWebCheckout } from '@rerun/contracts'
import type { ManagedCallCharge, ManagedCreditVerdict } from '@/lib/managed/types'

// No Stripe in this build: there is no trial to extend, no customer to keep in sync, and the
// foreman's usage is not metered against a credit.
export async function extendTrial(_workspaceId: number, _subscriptionId: string, _days: number, _idempotencyKey: string): Promise<boolean> {
    return false
}

export async function syncStripeCustomerEmail(_userId: string, _email: string): Promise<void> {}

export async function subscriptionHasCard(_subscriptionId: string, _timeoutMs: number): Promise<boolean> {
    return false
}

export async function grantRerunTopup(_workspaceId: number, _micros: number): Promise<boolean> {
    return false
}

export async function logRerunUsage(_params: { workspaceId: number; engineAgentId?: string | null; model: string; tier: string; inputTokens: number; outputTokens: number; costMicros: number }): Promise<void> {}

export type OpenRouterUsage = { prompt_tokens?: number; completion_tokens?: number; cost?: number; is_byok?: boolean; cost_details?: { upstream_inference_cost?: number | null } | null }

export function meteredFetch(_onUsage: (usage: OpenRouterUsage) => void): typeof globalThis.fetch {
    return globalThis.fetch
}

// Refer a friend gives a month of a plan, and this build sells none.
export type ReferrerWorkspace = { id: number; plan: string | null; subscription_status: string | null; stripe_customer_id: string | null; organization_id?: string | null }

export const referralViewFor: (workspace: ReferrerWorkspace, user: { id: string }) => Promise<ReferralView | null> = async () => null

export const referralCodeFor: (workspace: ReferrerWorkspace, user: { id: string }) => Promise<string | null> = async () => null

// Nothing is sold through the stores either: the app is told so, and a purchase is refused before
// anything is read.
export async function getStoreBilling(_req: Request, _ctx: WorkspaceContext, provider: StoreProvider): Promise<StoreBilling> {
    return notSoldStoreBilling(provider)
}

export const recordStorePurchase: (ctx: WorkspaceContext, request: StorePurchaseRequest) => Promise<StorePurchaseResult> = async () => {
    throw new AuthorizationError()
}

export const storeWebCheckoutUrl: (req: Request, ctx: WorkspaceContext, target: 'plan' | 'credit') => Promise<StoreWebCheckout> = async () => {
    throw new AuthorizationError()
}

// A self-hosted install calls a managed app with its own OAuth app and pays the third party itself:
// nothing is checked, billed, nor priced to its coworkers.
export const checkManagedCredit: (workspaceId: number, estimateMicros: number) => Promise<ManagedCreditVerdict> = async () => 'ok'

export const chargeManagedCall: (charge: ManagedCallCharge) => Promise<number> = async () => 0

export function managedPriceMultiplier(): number | null {
    return null
}
