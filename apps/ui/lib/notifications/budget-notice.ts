import { RERUN_BUDGET_ERROR_CODE, RUN_ERROR_CODES } from '@rerun/contracts'

export const BUDGET_EXHAUSTED_EVENT = 'workspace.budget.exhausted'
export const BUDGET_NOTICE_WINDOW_MS = 24 * 60 * 60_000

export type BudgetNoticeDecision = { insert: boolean; email: boolean }

// One notice per workspace per window, and a sandbox never gets the email side: its in-app row is
// enough for the expert working in it.
export function decideBudgetNotice({ recentNoticeExists, isSandbox }: { recentNoticeExists: boolean; isSandbox: boolean }): BudgetNoticeDecision {
    const insert = !recentNoticeExists
    return { insert, email: insert && !isSandbox }
}

// The first failing run that arms the engine's budget latch (and each probe after it) still arrives
// as a per-occurrence error webhook; the dedicated workspace notice replaces its email.
// A restart reports every run it interrupted at once, so those stay in the inbox but never mail:
// the point is to unstick the conversations, not to send one email per open chat.
// An AI account turned away fails every run on it: the admins get one alert naming the account.
const EMAIL_SUPPRESSING_CODES = new Set<string>([RERUN_BUDGET_ERROR_CODE, RUN_ERROR_CODES.engineRestarted, RUN_ERROR_CODES.unauthorized])

export function suppressesErrorEmail(kind: string, metadata: Record<string, unknown> | null | undefined): boolean {
    return kind === 'error' && typeof metadata?.errorCode === 'string' && EMAIL_SUPPRESSING_CODES.has(metadata.errorCode)
}
