export const BUDGET_EXHAUSTED_EVENT = 'workspace.budget.exhausted'
export const BUDGET_NOTICE_WINDOW_MS = 24 * 60 * 60_000

export type BudgetNoticeDecision = { insert: boolean; email: boolean }

// One notice per workspace per window, sent by email with it.
export function decideBudgetNotice({ recentNoticeExists }: { recentNoticeExists: boolean }): BudgetNoticeDecision {
    const insert = !recentNoticeExists
    return { insert, email: insert }
}
