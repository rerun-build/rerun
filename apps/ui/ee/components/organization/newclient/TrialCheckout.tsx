'use client'

import type { CheckoutProof as Proof } from '@rerun/cloud/testimonials.server'
import { TRIAL_DAYS, whiteLabelMonthlyCents } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { BillingDialogShell } from '@/ee/components/dialogs/billing/BillingDialogShell'
import { Headline } from '@/ee/components/dialogs/billing/parts'
import { StripeCheckoutProvider } from '@/ee/components/dialogs/billing/StripeCheckout'
import { PaneSkeleton } from '@/ee/components/dialogs/billing/SubscribeCheckout'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'

import { useMoney } from '../useMoney'
import { CheckoutProof } from './CheckoutProof'
import { PlanPayment, type Settling } from './PlanPayment'
import type { PlanSession } from './usePlanSession'
import { WhiteLabelPlanCard } from './WhiteLabelPlanCard'

type TrialCheckoutProps = {
    workspaces: number
    onWorkspaces: (count: number) => void
    // False for a card that already had its trial: the first month is paid today.
    trial: boolean
    endDate: string
    proof: Proof
    session: PlanSession | null
    refusal: Refusal | null
    settling: Settling
    problem: string | null
    onRetry: () => void
    onConfirming: (confirming: boolean) => void
    onConfirmed: (sessionId: string) => void
}

// The free trial, opened from its first client: the plan on the left, what is due today and the card on the right.
export function TrialCheckout({ workspaces, onWorkspaces, trial, endDate, proof, session, refusal, settling, problem, onRetry, onConfirming, onConfirmed }: TrialCheckoutProps) {
    const t = useTranslations('organization.newClient.checkout')
    const errorText = useErrorText()
    const { currency } = useCurrency()
    const amount = useMoney()(whiteLabelMonthlyCents(workspaces, currency))
    const title = trial ? t('title') : t('trialUsed.title')
    return (
        <BillingDialogShell
            title={title}
            mobileOrder="payment-first"
            intro={<Headline title={title} subtitle={trial ? t('subtitle', { days: TRIAL_DAYS }) : t('trialUsed.line', { amount, count: workspaces })} />}
            left={
                <>
                    <div className="mt-4 mb-3">
                        <WhiteLabelPlanCard workspaces={workspaces} trial={trial} endDate={endDate} onWorkspaces={onWorkspaces} />
                    </div>
                    <CheckoutProof proof={proof} />
                </>
            }
            right={
                session ? (
                    <StripeCheckoutProvider key={session.sessionId} clientSecret={session.clientSecret}>
                        <PlanPayment session={session} workspaces={workspaces} trial={trial} endDate={endDate} settling={settling} problem={problem} onConfirming={onConfirming} onConfirmed={() => onConfirmed(session.sessionId)} onReopen={onRetry} />
                    </StripeCheckoutProvider>
                ) : refusal ? (
                    <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                        <p className="max-w-xs text-sm text-pretty text-muted-foreground">{errorText(refusal)}</p>
                        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                            {t('tryAgain')}
                        </Button>
                    </div>
                ) : (
                    <PaneSkeleton />
                )
            }
        />
    )
}
