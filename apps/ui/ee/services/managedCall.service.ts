import 'server-only'

import { after } from 'next/server'
import { notifyBudgetExhausted } from '@/ee/services/budgetNotification.service'
import { announceLowCredit, ensureCurrentPeriod, getWorkspaceBudget, recordPaidDataUsage, remainingMicros } from '@/ee/services/rerunBudget.service'
import { rerunCreditBilledMicros, rerunCreditPriceMultiplier } from '@/ee/lib/billing/rerun-credit-price'
import type { ManagedCallCharge, ManagedCreditVerdict } from '@/lib/managed/types'

// A call of a managed app Rerun pays the third party for (the X API), billed on the workspace's Rerun
// credit at the credit's own margin, not at the paid data one. Same ledger as paid data, so Usage
// lists it beside the rest.

const managedCallCapability = (provider: string, operation: string) => `managed.${provider}.${operation}`

// The whole of the call has to fit in what is left, so a post with a link is not run on a credit
// that only covers a read.
export async function checkManagedCredit(workspaceId: number, estimateMicros: number): Promise<ManagedCreditVerdict> {
    const found = await getWorkspaceBudget(workspaceId)
    if (!found) return 'exhausted'
    if (found.closed) return 'closed'
    if (found.paused) return 'paused'
    const budget = await ensureCurrentPeriod(found)
    if (remainingMicros(budget) >= Math.max(rerunCreditBilledMicros(estimateMicros), 1)) return 'ok'
    after(() => notifyBudgetExhausted(workspaceId))
    return 'exhausted'
}

// Answers what came off the credit. Throws when the debit or the ledger did not land: the call already
// ran, so the caller logs it and still hands the result back.
export async function chargeManagedCall(charge: ManagedCallCharge): Promise<number> {
    const billed = rerunCreditBilledMicros(charge.costMicros)
    await recordPaidDataUsage({
        workspace_id: charge.workspaceId,
        engine_agent_id: charge.engineAgentId,
        tool: 'managed',
        capability: managedCallCapability(charge.provider, charge.operation),
        served_by: charge.provider,
        outcome: 'ok',
        provider_cost_micros: charge.costMicros,
        billed_micros: billed,
    })
    void announceLowCredit(charge.workspaceId, billed)
    return billed
}

// What a managed call's cost is multiplied by before it reaches the credit.
export function managedPriceMultiplier(): number | null {
    return rerunCreditPriceMultiplier()
}
