'use server'

import { requireAdminContext } from '@/app/api/_auth/ownership'
import { recordPlanNudgeShown } from '@/app/api/_services/plan-nudge.service'
import { readAnswers, writeAnswers } from '@/lib/foreman/profile'
import { isSubscriptionOfferMoment, type SubscriptionOfferMoment } from '@/lib/foreman/subscription-offer'
import type { PlanNudgeRecord } from '@rerun/contracts'

/** "Not now" on the plan card: the Chief of Staff stops leading to it, and relaunches it once when the credit runs low. */
export async function declineSubscriptionOfferAction(moment: SubscriptionOfferMoment): Promise<void> {
    if (!isSubscriptionOfferMoment(moment)) throw new Error('Unknown moment')
    const ctx = await requireAdminContext()
    const answers = await readAnswers(ctx)
    const offer = answers.foreman?.subscriptionOffer
    if (offer?.declined?.includes(moment)) return
    await writeAnswers(ctx, { ...answers, foreman: { ...answers.foreman, subscriptionOffer: { ...offer, declined: [...(offer?.declined ?? []), moment] } } }, false)
}

export async function recordPlanNudgeShownAction(): Promise<PlanNudgeRecord> {
    return recordPlanNudgeShown(await requireAdminContext())
}
