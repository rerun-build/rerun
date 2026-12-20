'use client'

import { RERUN_CONNECTION_ID } from '@rerun/contracts'
import { useState } from 'react'

import { declineSubscriptionOfferAction } from '@/app/api/_actions/foreman-subscription-offer.actions'
import { useClaudePlanOffered } from '@/components/connections/NoPlanNotice'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { planProviders } from '@/lib/engine/ai-sources'
import type { ForemanAnswers } from '@/lib/foreman/phase'
import { offerDeclined, type SubscriptionOfferMoment } from '@/lib/foreman/subscription-offer'
import { useSession } from '@/supabase/session/SessionProvider'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { isOfferedPlan, SubscriptionOfferCard, useOfferedPlanName, type SubscriptionOfferState } from './SubscriptionOfferCard'

// The plan card as the Chief of Staff leaves it: what it offers is read from the workspace, never from
// the model, and what became of it from the connections and the notes it keeps, so a reload draws it
// as it was left.
export function SubscriptionOfferWidget({ moment }: { moment: SubscriptionOfferMoment }) {
    const { workspaceAnswers, refreshWorkspaceAnswers } = useSession()
    const { connections, opencodeOffered, grokOffered, antigravityOffered, kimiOffered, microsoftOffered } = useWorkspaceConnections()
    const claudePlanOffered = useClaudePlanOffered()
    const credit = useRerunCredit()
    const planName = useOfferedPlanName()
    const [declinedNow, setDeclinedNow] = useState(false)
    const settings = useWorkspaceSettingsStore.getState

    const plans = planProviders(opencodeOffered, { claude: claudePlanOffered, grok: grokOffered, antigravity: antigravityOffered, kimi: kimiOffered, microsoft: microsoftOffered }).filter(isOfferedPlan)
    const own = connections.find(connection => connection.connected && connection.id !== RERUN_CONNECTION_ID)
    const declined = declinedNow || offerDeclined((workspaceAnswers as ForemanAnswers | null)?.foreman?.subscriptionOffer, moment)
    const state: SubscriptionOfferState = own ? { kind: 'connected', name: isOfferedPlan(own.provider) ? planName(own.provider) : own.name } : declined ? { kind: 'declined' } : { kind: 'open' }
    const metered = !credit.none && credit.budgetMicros > 0

    const decline = () => {
        setDeclinedNow(true)
        // Read again once kept, so a card drawn later, here or in another thread, stays folded.
        void declineSubscriptionOfferAction(moment)
            .then(() => refreshWorkspaceAnswers?.())
            .catch(err => console.error('Failed to keep "Not now" on the plan card', err))
    }

    return (
        <SubscriptionOfferCard
            plans={plans}
            state={state}
            credit={metered ? { leftMicros: Math.max(0, credit.budgetMicros - credit.usedMicros), totalMicros: credit.budgetMicros } : null}
            onConnect={plan => settings().addAiProvider(plan)}
            onApiKey={() => settings().openAiProviders('keys')}
            onDecline={decline}
            onOpenProviders={() => settings().openAiProviders('plans')}
        />
    )
}
