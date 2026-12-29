'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { useStartPending } from '@/lib/onboarding/useStartPending'
import { hasPendingStart, useOnboardingStore } from '@/stores/onboarding.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { Loader2Icon, CreditCardIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

// Template titles are editorial and unbounded, so they are clamped before reaching a button.
function short(title: string): string {
    return title.length > 40 ? `${title.slice(0, 39)}…` : title
}

// Shown when the user returns from Stripe checkout with something parked: a first-agent draft, or a
// template opened through a shared link. Once the subscription is live (webhook applied the plan,
// surfaced via realtime), starting claims a Space from the pool and lands the parked work inside it.
export function PostPaymentDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations('billing.postPayment')
    const { workspace } = useSession()
    const startPending = useStartPending()
    const pendingTemplate = useOnboardingStore(s => s.pendingTemplate)
    const parked = useOnboardingStore(s => hasPendingStart(s))
    const [starting, setStarting] = useState(false)

    // The plan is applied by the Stripe webhook, which can land a moment after the redirect. We wait
    // for it to flow in (realtime) before letting the user start, so the claim isn't gated.
    const subscriptionReady = isSubscriptionEntitled(workspace?.subscription_status)

    // A share link reopens its own card on return and unparks itself: once the plan is live, nothing is
    // left to start here, and this dialog would only cover the coworkers being placed.
    const nothingToStart = subscriptionReady && !parked && !starting
    useEffect(() => {
        if (open && nothingToStart) onOpenChange(false)
    }, [open, nothingToStart, onOpenChange])

    const handleStart = async () => {
        if (!workspace || starting) return
        setStarting(true)
        try {
            await startPending()
            onOpenChange(false)
        } catch {
            setStarting(false)
        }
    }

    // A template parked from its sheet was never placed: what follows is the board, not an install that
    // would run by itself.
    const needsPlacement = !!pendingTemplate?.needsPlacement
    const readyDescription = pendingTemplate
        ? needsPlacement
            ? t('ready.place', { title: short(pendingTemplate.title) })
            : t('ready.setUp', { title: short(pendingTemplate.title) })
        : t('ready.first')
    const count = pendingTemplate?.agentCount ?? 1
    const many = count > 1
    const idleLabel = needsPlacement ? (many ? t('button.placeMany', { count }) : t('button.placeOne')) : many ? t('button.startMany', { count }) : t('button.startOne')
    const busyLabel = needsPlacement ? (many ? t('button.placingMany', { count }) : t('button.placingOne')) : many ? t('button.startingMany', { count }) : t('button.startingOne')

    return (
        <Dialog open={open && !nothingToStart} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeaderBar icon={CreditCardIcon} title={t('title')} />
                <DialogDescription>{subscriptionReady ? readyDescription : t('finalizing')}</DialogDescription>
                <DialogFooter>
                    <Button onClick={handleStart} disabled={!subscriptionReady || starting}>
                        {(starting || !subscriptionReady) && <Loader2Icon className="size-4 animate-spin" />}
                        {starting ? busyLabel : subscriptionReady ? idleLabel : t('button.finalizing')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
