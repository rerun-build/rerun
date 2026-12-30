'use client'

import { settleSlotsCheckoutAction } from '@/app/api/_actions/apps.actions'
import { useCanRefer } from '@/hooks/useCanRefer'
import { PAID_APP_PARAM, SLOTS_CHECKOUT_PARAM, isAppSlug } from '@/lib/apps/types'
import { clearSearchParams } from '@/lib/clear-search-params'
import { BILLING_PARAM, billingLinkOf } from '@/lib/deep-links/billing-link'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { useBillingStore } from '@/stores/billing.store'
import { hasPendingStart, useOnboardingStore } from '@/stores/onboarding.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useTemplateFlowStore } from '@/stores/template-flow.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { usePaidAppsStore } from '@rerun/cloud/apps.client'
import { appNeedsSlot } from '@rerun/contracts'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

// The Checkout of a lifetime workspace's machine size lives in `ee/`, which this file may not import:
// HomeContent hands its parameter and its action over, as a constant so the effect never re-runs for it.
export type MachineCheckout = { param: string; settle: (sessionId: string) => Promise<unknown> }

export function useBillingLinks(machineCheckout: MachineCheckout) {
    const searchParams = useSearchParams()
    const { workspace, loading } = useSession()
    const canRefer = useCanRefer()
    const [postPaymentOpen, setPostPaymentOpen] = useState(false)

    // Back from Stripe with a coworker draft waiting (onboarding): offer to start it.
    useEffect(() => {
        if (billingLinkOf(searchParams.get(BILLING_PARAM)) !== 'checkout_success') return
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (hasPendingStart(useOnboardingStore.getState())) setPostPaymentOpen(true)
        clearSearchParams(BILLING_PARAM)
    }, [searchParams])

    // Back from the Checkout of a lifetime workspace's first slot, or from leaving it: the slot is
    // settled without waiting for the webhook, then the app reopens where the purchase started.
    useEffect(() => {
        const slug = searchParams.get(PAID_APP_PARAM)
        if (!isAppSlug(slug) || loading) return
        const sessionId = searchParams.get(SLOTS_CHECKOUT_PARAM)
        clearSearchParams(PAID_APP_PARAM, SLOTS_CHECKOUT_PARAM)
        void (sessionId && appNeedsSlot(slug) ? settleSlotsCheckoutAction(slug, sessionId) : Promise.resolve()).finally(() => usePaidAppsStore.getState().openApp(slug))
    }, [searchParams, loading])

    // Every end-of-access email links here: open billing straight away, once the account is known.
    // Back from the Checkout of a lifetime workspace's first machine size, the size is settled first,
    // without waiting for the webhook, and billing opens on it.
    // The email about a disk filling up links to `billing=storage`, which opens on the storage.
    // The referral email links to `billing=referrals`, which opens Invite a friend in My account, or
    // billing when the workspace can no longer refer (its plan lapsed): that page is not there then.
    // Handled once: the settle rewrites the workspace row, realtime hands a new `workspace` while the
    // router may still read the URL this effect already cleaned, and each re-run settled and reopened billing (RER-1096).
    const handledBillingLink = useRef<string | null>(null)
    useEffect(() => {
        const link = billingLinkOf(searchParams.get(BILLING_PARAM))
        if (link !== 'plans' && link !== 'storage' && link !== 'referrals') {
            handledBillingLink.current = null
            return
        }
        if (loading || !workspace) return
        const machineSession = searchParams.get(machineCheckout.param)
        const key = `${link}:${machineSession ?? ''}`
        if (handledBillingLink.current === key) return
        handledBillingLink.current = key
        clearSearchParams(BILLING_PARAM, machineCheckout.param)
        if (isManagedWorkspace(workspace)) return
        if (link === 'referrals' && canRefer) return useSettingsStore.getState().openSettings('invite')
        if (!machineSession) return useBillingStore.getState().openBilling(link === 'storage' ? 'storage_pack' : undefined, 'email_link')
        void machineCheckout.settle(machineSession).finally(() => useBillingStore.getState().openBilling('machine', 'machine_checkout'))
    }, [searchParams, loading, workspace, machineCheckout, canRefer])

    // A trial given up from a template's page: nothing was committed, and the parked template has
    // nothing left to bring it back. Its page reopens where it was left and the entry is unparked,
    // otherwise it lingers and makes the board look busy.
    useEffect(() => {
        if (billingLinkOf(searchParams.get(BILLING_PARAM)) !== 'checkout_cancel') return
        const parked = useOnboardingStore.getState().pendingTemplate
        if (parked?.needsPlacement) {
            useOnboardingStore.getState().clearPendingTemplate()
            useTemplateFlowStore.getState().openLink(parked.slug)
        }
        clearSearchParams(BILLING_PARAM)
    }, [searchParams])

    return { postPaymentOpen, setPostPaymentOpen }
}
