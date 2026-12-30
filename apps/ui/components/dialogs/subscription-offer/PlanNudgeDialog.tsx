'use client'

import { Orb } from '@rerun/ui/foreman'
import { ScrollFade } from '@rerun/ui/primitives'

import { SplitDialogContent } from '@/components/dialogs/SplitDialogContent'
import type { OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import { Button } from '@/components/ui/button'
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { SUBSCRIPTION_PROVIDERS } from '@/lib/engine/subscription-providers'
import { useTranslations } from 'next-intl'

import { OfferArguments } from './offer-arguments'
import { OfferFooter } from './offer-footer'
import { OfferBoardPanel } from './OfferBoardPanel'
import { OfferConnect } from './OfferConnect'

type PlanNudgeProps = {
    open: boolean
    // Only the plans this workspace may connect: a restricted lifetime has no Claude.
    plans: OfferedPlan[]
    onConnect: (plan: OfferedPlan) => void
    onApiKey: () => void
    onLater: () => void
}

// Shown after a while of use to a workspace that runs on nothing of its own (`PlanNudge` decides when).
// Every way in lands on the add page of that provider in AI providers; every way out is "Later",
// Escape included. Plan tiles and the three arguments on the left, the board of a team already
// running on its own plans on the right.
export function PlanNudgeDialog({ open, plans, onConnect, onApiKey, onLater }: PlanNudgeProps) {
    const t = useTranslations('dialogs.subscriptionOffer.nudge')
    const credits = useWorkspaceFeature('credits')
    return (
        <Dialog open={open} onOpenChange={next => !next && onLater()}>
            <SplitDialogContent aside={<OfferBoardPanel className="border-s" />}>
                <div className="flex h-full min-h-0 flex-col p-6 sm:p-8">
                    <DialogHeader className="mb-5">
                        <Orb size={40} state="speaking" facing="right" className="mb-4" />
                        <DialogTitle className="text-xl font-semibold text-balance">{t('title')}</DialogTitle>
                        <DialogDescription>{t(credits ? 'description' : 'descriptionNoCredits')}</DialogDescription>
                    </DialogHeader>
                    <OfferConnect providers={SUBSCRIPTION_PROVIDERS.filter(provider => plans.includes(provider))} onPick={onConnect} onKey={onApiKey} onOpencode={plans.includes('opencode') ? () => onConnect('opencode') : undefined} />
                    <ScrollFade className="-mx-1 flex min-h-0 flex-1 flex-col px-1 [&>div]:my-auto [&>div]:py-6">
                        <OfferArguments />
                    </ScrollFade>
                    <OfferFooter>
                        <Button variant="ghost" onClick={onLater}>
                            {t('later')}
                        </Button>
                    </OfferFooter>
                </div>
            </SplitDialogContent>
        </Dialog>
    )
}
