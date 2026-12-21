import { useState } from 'react'

import { NoPlanOffer } from '@/components/billing/NoPlanOffer'
import { PaywallModal, useLegalLinks, usePlanOffers } from '@/components/billing/PaywallScreen'
import { useStorePurchase } from '@/store/useStorePurchase'

const PLAN_KINDS = ['plan'] as const

// The end of the questions where the store sells the plan: the paywall rises at once, its trial
// behind the store's payment sheet. Its cross leads to the plan-less screen, which sells the same
// trial, never to a trial without the store. `onPurchased` once the plan is bought: the machine is
// set up then, not before.
export function OnboardingPurchase({ onPurchased }: { onPurchased: () => void }) {
    const [paywall, setPaywall] = useState(true)
    const store = useStorePurchase({ surface: 'no_plan', kinds: PLAN_KINDS, onPurchased })
    const legal = useLegalLinks()
    const { offers, unpriced } = usePlanOffers(store, store.billing?.plan.offer)
    return (
        <>
            <NoPlanOffer offers={offers} unpriced={unpriced} onStart={() => setPaywall(true)} onRestore={store.restore} onTerms={legal.onTerms} onPrivacy={legal.onPrivacy} />
            <PaywallModal
                open={paywall}
                context="onboarding"
                closable
                onClose={() => setPaywall(false)}
                onDone={() => {
                    setPaywall(false)
                    onPurchased()
                }}
            />
        </>
    )
}
