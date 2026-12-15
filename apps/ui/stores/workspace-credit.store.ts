import { create } from 'zustand'

// The columns of a workspace that move with every model call it is billed for. Kept here rather than
// on the session's workspace: a new workspace object for each of them re-rendered every component that
// reads the session, the board included, several times a minute while a coworker worked.
const CREDIT_COLUMNS = ['rerun_used_micros', 'rerun_budget_micros', 'rerun_topup_micros', 'rerun_period_anchor', 'rerun_credit_paused_at'] as const

type CreditColumn = (typeof CREDIT_COLUMNS)[number]

export type WorkspaceCreditColumns = { [K in CreditColumn]?: K extends 'rerun_period_anchor' | 'rerun_credit_paused_at' ? string | null : number }

type WorkspaceCreditState = { workspaceId: number | null; credit: WorkspaceCreditColumns | null }

export const useWorkspaceCreditStore = create<WorkspaceCreditState>(() => ({ workspaceId: null, credit: null }))

export function creditOf(row: WorkspaceCreditColumns): WorkspaceCreditColumns {
    return Object.fromEntries(CREDIT_COLUMNS.map(column => [column, row[column]])) as WorkspaceCreditColumns
}

// Whether two rows of the same workspace differ in any of `columns` but their credit.
export function sameApartFromCredit(a: object, b: object, columns: readonly string[]): boolean {
    const credit = new Set<string>(CREDIT_COLUMNS)
    return columns.every(column => credit.has(column) || Object.is((a as Record<string, unknown>)[column], (b as Record<string, unknown>)[column]))
}
