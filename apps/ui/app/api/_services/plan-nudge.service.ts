import 'server-only'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { readAnswers, writeAnswers } from '@/lib/foreman/profile'
import { planNudgeSlotOpen, type PlanNudgeRecord, type PlanNudgeState } from '@rerun/contracts'

export async function readPlanNudge(ctx: WorkspaceContext): Promise<PlanNudgeState> {
    const answers = await readAnswers(ctx)
    return { shownAt: answers.foreman?.subscriptionOffer?.nudgeShownAt ?? [] }
}

// Kept before the pop-in opens, whichever way it is then left. A device whose count of shows is
// older than another's is refused here, so two tabs or the phone never spend both shows the same day.
export async function recordPlanNudgeShown(ctx: WorkspaceContext): Promise<PlanNudgeRecord> {
    const answers = await readAnswers(ctx)
    const offer = answers.foreman?.subscriptionOffer
    const shownAt = offer?.nudgeShownAt ?? []
    if (!planNudgeSlotOpen(shownAt, Date.now())) return { shownAt, recorded: false }
    const next = [...shownAt, new Date().toISOString()]
    await writeAnswers(ctx, { ...answers, foreman: { ...answers.foreman, subscriptionOffer: { ...offer, nudgeShownAt: next } } }, false)
    return { shownAt: next, recorded: true }
}
