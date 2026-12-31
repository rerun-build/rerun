'use client'

import type { SharedCoworkers } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { useLocale, useTranslations } from 'next-intl'
import { useTransition } from 'react'
import { isSubscriptionEntitled, basePriceCents, trialOffer, trialOfferLine } from '@rerun/cloud/billing'
import { startPlan } from '@rerun/cloud/billing.client'
import { CreditCard, LayoutGridIcon, type LucideIcon } from '@/lib/icons'
import { TRIAL_DAYS, formatAmount, trialLimitsCaption } from '@rerun/contracts'
import { useCoworkerNames } from '@/components/agent/share/useCoworkerNames'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { useBoxViewer } from '@/hooks/useBoxAccess'
import { useBoardStore } from '@/stores/board.store'
import { useOnboardingStore } from '@/stores/onboarding.store'
import { useSession } from '@/supabase/session/SessionProvider'

// Adding a shared agent is two doors rather than the template's three: have a plan, place the
// agent. There is nothing to buy, so nothing sits between them. Same ladder, same parking on the
// way to Stripe, one rung shorter.
type ShareGate = 'plan' | 'place'

type ShareStep = { label: string; caption: string; icon: LucideIcon }

export type AgentShareCta = {
    gate: ShareGate
    label: string
    note: string | null
    steps: ShareStep[]
    pending: boolean
    // The workspace cannot take it on, and why.
    disabledReason?: string
    run: () => void
}

export function useAgentShareCta(token: string, { coworkers }: SharedCoworkers, onDone: () => void): AgentShareCta {
    const { workspace } = useSession()
    const [pending, startTransition] = useTransition()
    const requestCreation = useBoardStore(s => s.requestCreation)
    const viewer = useBoxViewer()

    const t = useTranslations('agent.shareCta')
    const tTrial = useTranslations('billing.trialOffer')
    const tManaged = useTranslations('managed.paused')
    const manager = useWorkspaceManager()
    const locale = useLocale()
    const { currency } = useCurrency()
    const namesOf = useCoworkerNames()

    const planPrice = formatAmount(basePriceCents('monthly', currency), currency, locale)
    const offer = trialOffer(workspace)
    const trialEligible = offer !== 'paid'

    const trialStep: ShareStep = trialEligible
        ? { label: tTrial('startTrial', { days: TRIAL_DAYS }), caption: trialLimitsCaption(tTrial), icon: CreditCard }
        : { label: tTrial('subscribe', { price: planPrice }), caption: tTrial('billedToday'), icon: CreditCard }
    const placeStep: ShareStep = { label: t('placeLabel'), caption: t('placeCaption'), icon: LayoutGridIcon }

    const addLabel = coworkers.length > 1 ? t('addAll', { count: coworkers.length }) : t('add')

    const place = () => {
        requestCreation({ kind: 'share', token, agentName: namesOf(coworkers.map(({ agent }) => agent.name)) }, viewer)
        onDone()
    }

    // The token is parked before starting the plan: it is the only trace that survives the round
    // trip, and it is what brings the card back on the way in.
    const startTrial = () => {
        useOnboardingStore.getState().setPendingShareLink(token)
        startTransition(() => startPlan('agent_share'))
    }

    // A workspace with no Space at all is still in onboarding: the drop on the placeholder is what
    // triggers signup and the paywall, so gating here would only get in the way of that moment.
    const hasSpace = useBoardStore.getState().spaces.length > 0
    if (manager && !isSubscriptionEntitled(workspace?.subscription_status)) {
        return { gate: 'place', label: addLabel, note: null, steps: [], pending, disabledReason: tManaged('reason', { manager: manager.name }), run: () => {} }
    }
    if (hasSpace && !isSubscriptionEntitled(workspace?.subscription_status)) {
        return {
            gate: 'plan',
            label: trialEligible ? t('trialAdd') : t('planAdd', { price: planPrice }),
            note: trialEligible ? trialOfferLine(offer, tTrial, locale, currency) : tTrial('trialUsed'),
            steps: [trialStep, placeStep],
            pending,
            run: startTrial,
        }
    }

    return { gate: 'place', label: addLabel, note: null, steps: [], pending, run: place }
}
