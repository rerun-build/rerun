import { BILLING_ENABLED, rerunCreditTotalMicros } from '@rerun/cloud/billing'
import type { HubRerunCredit } from '@rerun/contracts'
import { runsOnOrganizationKey } from '@/ee/services/organization-workspace-models.service'
import { ensureCurrentPeriod, getWorkspaceBudget, remainingMicros } from '@/ee/services/rerunBudget.service'

export function isAiStatusHubTool(name: string): name is 'rerun_credit' {
    return name === 'rerun_credit'
}

// A self-hosted install sells no credit, so it has none to report; nor does a workspace whose
// organization closed the credit, or pays every one of its models with a key, where the credit says nothing of them.
export async function readRerunCredit(workspaceId: number): Promise<{ credit: HubRerunCredit | null }> {
    if (!BILLING_ENABLED) return { credit: null }
    const stored = await getWorkspaceBudget(workspaceId)
    if (!stored || stored.closed) return { credit: null }
    if (stored.managed && (await runsOnOrganizationKey({ id: workspaceId }))) return { credit: null }
    const budget = await ensureCurrentPeriod(stored)
    return {
        credit: {
            remainingMicros: remainingMicros(budget),
            usedMicros: budget.usedMicros,
            totalMicros: rerunCreditTotalMicros({ rerun_budget_micros: budget.budgetMicros, rerun_used_micros: budget.usedMicros, rerun_topup_micros: budget.topupMicros }),
            paused: budget.paused,
            resetsAt: budget.currentPeriodEnd,
        },
    }
}
