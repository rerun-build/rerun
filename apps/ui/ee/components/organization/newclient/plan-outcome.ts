import { sleep } from '@rerun/contracts'

import { readOrganizationCheckoutAction } from '@/ee/actions/organization-start.actions'
import type { CheckoutReturn } from '@/ee/services/organization-signup.service'

import { attempt } from '../attempt'

export const POLL_MS = 2_000
export const SLOW_POLL_MS = 10_000
export const SLOW_AFTER_MS = 30_000

export type PlanOutcome = Exclude<CheckoutReturn, { state: 'pending' }>

type AwaitOptions = {
    // Stripe already said the payment went through: a session that still reads as open is only late.
    confirmed: boolean
    signal: AbortSignal
    onSlow: () => void
}

// What the payment led to. The server starts the plan and makes the client as soon as Stripe says it is paid, without
// waiting for the webhook. Never gives up on its own: the card may have been taken. Null once nobody waits.
export async function awaitPlanOutcome(sessionId: string, { confirmed, signal, onSlow }: AwaitOptions): Promise<PlanOutcome | null> {
    const startedAt = Date.now()
    while (!signal.aborted) {
        const result = await attempt(() => readOrganizationCheckoutAction(sessionId))
        if (signal.aborted) return null
        const slow = Date.now() - startedAt > SLOW_AFTER_MS
        if (result.ok && result.state !== 'pending' && !(result.state === 'canceled' && confirmed && !slow)) return result
        if (slow) onSlow()
        await sleep(slow ? SLOW_POLL_MS : POLL_MS)
    }
    return null
}
