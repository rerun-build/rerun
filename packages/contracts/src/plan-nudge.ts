import { z } from 'zod'
import { DAY_MS } from './durations.js'

// The pop-in that asks a workspace running on nothing of its own to connect its AI plan: shown once
// after this much active use, and once more no sooner than the gap after that. The count lives on the
// workspace, so the web, the desktop and the phone share it.
export const PLAN_NUDGE_ACTIVE_MINUTES = 25
export const PLAN_NUDGE_MAX_SHOWS = 2
export const PLAN_NUDGE_GAP_DAYS = 3
// Never on load: a session first has to be in use for this long.
export const PLAN_NUDGE_SESSION_MINUTES = 1

// GET /api/v1/plan-nudge: when the pop-in was shown on this workspace, oldest first.
export const planNudgeStateSchema = z.object({ shownAt: z.array(z.string()) })
export type PlanNudgeState = z.infer<typeof planNudgeStateSchema>

// POST /api/v1/plan-nudge: `recorded` is false when another device took the slot first, and nothing opens.
export const planNudgeRecordSchema = planNudgeStateSchema.extend({ recorded: z.boolean() })
export type PlanNudgeRecord = z.infer<typeof planNudgeRecordSchema>

export type PlanNudgeClock = {
    shownAt: readonly string[]
    // Cumulated on this device for this workspace.
    activeMinutes: number
    // Since the app was opened this time.
    sessionMinutes: number
    now: number
}

// The part of the rule the hub holds too, since it alone sees every device's shows.
export function planNudgeSlotOpen(shownAt: readonly string[], now: number): boolean {
    if (shownAt.length >= PLAN_NUDGE_MAX_SHOWS) return false
    const last = Math.max(...shownAt.map(at => Date.parse(at)).filter(Number.isFinite))
    return !Number.isFinite(last) || now - last >= PLAN_NUDGE_GAP_DAYS * DAY_MS
}

export function planNudgeDue({ shownAt, activeMinutes, sessionMinutes, now }: PlanNudgeClock): boolean {
    if (activeMinutes < PLAN_NUDGE_ACTIVE_MINUTES || sessionMinutes < PLAN_NUDGE_SESSION_MINUTES) return false
    return planNudgeSlotOpen(shownAt, now)
}
