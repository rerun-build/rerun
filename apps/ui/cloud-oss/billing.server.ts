import 'server-only'

import type { ReferralView } from '@rerun/contracts'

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

export type OpenRouterUsage = { prompt_tokens?: number; completion_tokens?: number; cost?: number; cost_details?: { upstream_inference_cost?: number | null } | null }

export function meteredFetch(_onUsage: (usage: OpenRouterUsage) => void): typeof globalThis.fetch {
    return globalThis.fetch
}

// Refer a friend gives a month of a plan, and this build sells none.
export type ReferrerWorkspace = { id: number; plan: string | null; subscription_status: string | null; stripe_customer_id: string | null; organization_id?: string | null }

export const referralViewFor: (workspace: ReferrerWorkspace, user: { id: string }) => Promise<ReferralView | null> = async () => null

export const referralCodeFor: (workspace: ReferrerWorkspace, user: { id: string }) => Promise<string | null> = async () => null
