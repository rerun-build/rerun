import type { Provider } from '@rerun/contracts'
import { claudePlanLimits } from './claude-plan-limits.js'
import { codexPlanLimits } from './codex-plan-limits.js'
import { grokPlanLimits } from './grok-plan-limits.js'
import { antigravityPlanLimits } from './agy-plan-limits.js'
import { kimiPlanLimits } from './kimi-plan-limits.js'
import { opencodePlanLimits } from './opencode-plan-limits.js'
import type { PlanLimitsReader } from './plan-limits-reader.js'
import type { LoadedConnection } from './types.js'

export const PLAN_LIMIT_READERS = {
    claude: claudePlanLimits,
    codex: codexPlanLimits,
    opencode: opencodePlanLimits,
    grok: grokPlanLimits,
    antigravity: antigravityPlanLimits,
    kimi: kimiPlanLimits,
} as const satisfies Partial<Record<Provider, PlanLimitsReader>>

export function planLimitsReaderOf(provider: Provider): PlanLimitsReader | undefined {
    return provider in PLAN_LIMIT_READERS ? PLAN_LIMIT_READERS[provider as keyof typeof PLAN_LIMIT_READERS] : undefined
}

const readers = (): PlanLimitsReader[] => Object.values(PLAN_LIMIT_READERS)

export function refreshStalePlanLimits(connections: LoadedConnection[]): void {
    for (const reader of readers()) reader.refreshStale(connections)
}

// New keys can be another account altogether: its plan is read again at once, not five minutes later.
export function forgetPlanLimitAttempts(connectionId: string): void {
    for (const reader of readers()) reader.forget(connectionId)
}

// Waits for the plan-limit reads in flight at the moment of the call, capped since a CLI that hangs
// must not hold anyone. The order of the call decides what is waited for: the plain connections list
// calls it before its stale refreshes, so it waits on a run's read or one an earlier list started,
// never on its own; the list with `?fresh=1` (the AI providers panel) and `ai_status` call it after
// them, so they answer with the reading they just started.
const PENDING_PLAN_LIMITS_MAX_WAIT_MS = 5_000

export async function awaitPendingPlanLimits(connections: LoadedConnection[]): Promise<void> {
    const pending = connections.flatMap(connection => readers().flatMap(reader => reader.pending(connection.id) ?? []))
    if (!pending.length) return
    let cap: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
        Promise.all(pending),
        new Promise<void>(resolve => {
            cap = setTimeout(resolve, PENDING_PLAN_LIMITS_MAX_WAIT_MS)
        }),
    ])
    if (cap) clearTimeout(cap)
}
