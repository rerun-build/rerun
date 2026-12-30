import { WHITE_LABEL_SELF_SERVE_MAX, type autoTopUpRuleSchema, type OrganizationBillingView } from '@rerun/contracts'
import type { z } from 'zod'

export type AutoTopUpRule = z.infer<typeof autoTopUpRuleSchema>

export type AutoTopUp = NonNullable<OrganizationBillingView['autoTopUp']>

export type AutoTopUpChange = AutoTopUpRule & { enabled: boolean }

const DEFAULT_THRESHOLD = 2
const DEFAULT_BATCH = 5
const DEFAULT_TOP_UPS = 4

function defaultAutoTopUp(seats: number): AutoTopUp {
    return { enabled: false, pausedAt: null, threshold: DEFAULT_THRESHOLD, batch: DEFAULT_BATCH, max: Math.min(seats + DEFAULT_TOP_UPS * DEFAULT_BATCH, WHITE_LABEL_SELF_SERVE_MAX) }
}

type AutoTopUpColumns = Record<'auto_top_up_threshold' | 'auto_top_up_batch' | 'auto_top_up_max', number | null> & { auto_top_up_enabled: boolean; auto_top_up_paused_at: string | null }

// The rule an owner saved, or the one the form opens on.
export function autoTopUpOf(row: AutoTopUpColumns, seats: number): AutoTopUp {
    const { auto_top_up_threshold: threshold, auto_top_up_batch: batch, auto_top_up_max: max } = row
    if (threshold === null || batch === null || max === null) return defaultAutoTopUp(seats)
    return { enabled: row.auto_top_up_enabled, pausedAt: row.auto_top_up_paused_at, threshold, batch, max }
}

export function seatsAfterTopUp({ batch, max }: AutoTopUpRule, seats: number): number {
    return Math.max(seats, Math.min(max, seats + batch))
}

export function topsUpAt(rule: AutoTopUpRule, seats: number, activeWorkspaces: number): boolean {
    return seats < rule.max && seats - activeWorkspaces <= rule.threshold
}
