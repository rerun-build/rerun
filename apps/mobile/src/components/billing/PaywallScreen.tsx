import { hubPath, isStoreProvider, mobilePages } from '@rerun/contracts'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Modal } from 'react-native'
import { useLocale } from 'use-intl'

import { fetchStoreWebCheckout } from '@/api/billing'
import { useAuth } from '@/auth/AuthProvider'
import { useCaller } from '@/auth/useCaller'
import { AlreadyPro } from '@/components/billing/AlreadyPro'
import { planDates, type PlanOffers, type Unpriced } from '@/components/billing/bits'
import { ModelsSheet } from '@/components/billing/ModelsSheet'
import { Paywall, type PaywallContext } from '@/components/billing/Paywall'
import { ProWelcome } from '@/components/billing/ProWelcome'
import { useIsSplit } from '@/components/layout/PaneSize'
import { environment } from '@/config/environment'
import { useLegalUrl } from '@/data/useBrand'
import { openInPhoneBrowser } from '@/lib/url'
import { storefrontCountry } from '@/store'
import { monthlyPlanId, planOffers, YEARLY_PLAN_ID, type PlanOffer } from '@/store/offers'
import type { PurchaseSurface } from '@/store/purchase-analytics'
import { useStorePurchase, type StorePurchase } from '@/store/useStorePurchase'

const SURFACES: Record<PaywallContext, PurchaseSurface> = { onboarding: 'onboarding', upgrade: 'upgrade', 'trial-ended': 'trial_ended' }

const PLAN_KINDS = ['plan'] as const

// Rerun's own web app in the phone's browser, where the person is signed in.
export function openWebApp() {
    void openInPhoneBrowser(`${environment.apiUrl}${hubPath(mobilePages.webApp, {})}`)
}

// The plan's prices for a screen that sells it, `offer` picking the monthly product, or, once the store
// has answered without them, the retry that takes their place. Never a way to the web's checkout here:
// outside the United States, a link to pay elsewhere breaks the store's rules (3.1.1).
export function usePlanOffers(store: StorePurchase, offer: PlanOffer | undefined): { offers: PlanOffers | null; unpriced: Unpriced | null } {
    const locale = useLocale()
    const offers = planOffers(store.items, locale, offer)
    // Neither the hub nor the store answered (offline): the same retry, rather than a skeleton for good.
    if (offers || (store.items === null && !store.billingFailed)) return { offers, unpriced: null }
    return { offers: null, unpriced: { onRetry: store.retryPrices } }
}

// Opens the web's checkout in the phone's browser, for a US storefront only: the hub signs the link.
export function useWebCheckout(target: 'plan' | 'credit'): () => void {
    const caller = useCaller()
    return () => {
        if (!caller) return
        void storefrontCountry()
            .then(storefront => fetchStoreWebCheckout(caller, target, storefront))
            .then(({ url }) => openInPhoneBrowser(url))
            .catch(error => console.warn('[store] the web checkout did not open', error))
    }
}

export function useLegalLinks() {
    const termsUrl = useLegalUrl('terms')
    const privacyUrl = useLegalUrl('privacy')
    const open = (url: string | null) => {
        if (url) void WebBrowser.openBrowserAsync(url)
    }
    return { onTerms: () => open(termsUrl), onPrivacy: () => open(privacyUrl) }
}

// The paywall with the store's offer, then the welcome once the plan is bought. `onClose`: the cross;
// `onDone`: Continue on the welcome. A workspace already on Pro reads where its plan is managed.
type PaywallScreenProps = { context: PaywallContext; closable: boolean; onClose: () => void; onDone: () => void; onPurchased?: () => void }

export function PaywallScreen({ context, closable, onClose, onDone, onPurchased }: PaywallScreenProps) {
    const [welcome, setWelcome] = useState(false)
    const [models, setModels] = useState(false)
    const { refreshMe } = useAuth()
    const store = useStorePurchase({
        surface: SURFACES[context],
        kinds: PLAN_KINDS,
        onPurchased: () => {
            onPurchased?.()
            setWelcome(true)
        },
        deferAccountRefresh: true,
    })
    const legal = useLegalLinks()
    const openWeb = useWebCheckout('plan')
    const billing = store.billing
    const offer = context === 'trial-ended' ? 'buy' : billing?.plan.offer
    const { offers, unpriced } = usePlanOffers(store, offer)

    if (welcome) return <ProWelcome onContinue={() => void refreshMe().catch(() => {}).finally(onDone)} />

    const reason = billing?.plan.reason
    if (billing && billing.plan.offer === 'none' && (reason === 'subscribed' || reason === 'billed_on_web' || reason === 'other_store')) {
        return (
            <AlreadyPro
                interval={billing.plan.interval}
                dates={planDates(billing.plan)}
                otherStore={reason === 'other_store' && isStoreProvider(billing.plan.billedBy) ? billing.plan.billedBy : null}
                onManage={reason === 'subscribed' ? store.manage : null}
                onWeb={reason === 'billed_on_web' && billing.webCheckout ? openWebApp : null}
                onClose={onClose}
            />
        )
    }

    return (
        <>
            <Paywall
                context={context}
                closable={closable}
                offers={offers}
                unpriced={unpriced}
                status={store.status}
                webCheckout={Boolean(billing?.webCheckout)}
                onClose={onClose}
                onPlanChange={store.clearFailure}
                onModels={() => setModels(true)}
                onBuy={plan => store.purchase(plan === 'monthly' ? monthlyPlanId(offer) : YEARLY_PLAN_ID)}
                onWeb={openWeb}
                onRestore={store.restore}
                onTerms={legal.onTerms}
                onPrivacy={legal.onPrivacy}
            />
            <ModelsSheet open={models} onClose={() => setModels(false)} />
        </>
    )
}

// The paywall where the app's Stack is not mounted (the onboarding, a workspace without a plan): a
// push there would pile up a copy of the root layout (RER-524), so it rises as a modal of its own.
// Full screen on a phone, the centred sheet of an iPad.
export function PaywallModal({ open, ...props }: PaywallScreenProps & { open: boolean }) {
    const split = useIsSplit()
    return (
        <Modal visible={open} animationType="slide" presentationStyle={split ? 'formSheet' : 'fullScreen'} onRequestClose={props.closable ? props.onClose : () => {}}>
            <PaywallScreen {...props} />
        </Modal>
    )
}
