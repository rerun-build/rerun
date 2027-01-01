'use client'

import { track } from '@rerun/analytics/client'
import { whiteLabelMonthlyCents } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { useCheckout } from '@stripe/react-stripe-js/checkout'
import type { StripeExpressCheckoutElementConfirmEvent } from '@stripe/stripe-js'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PayFooter, PayHeader, PriceLine, UsdFlow } from '@/ee/components/dialogs/billing/parts'
import { StripePaymentFields } from '@/ee/components/dialogs/billing/StripeCheckout'
import { acceptOrganizationTermsAction, resizeOrganizationCheckoutAction } from '@/ee/actions/organization-start.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { CreditCardIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'

import { attempt } from '../attempt'
import { useMoney } from '../useMoney'
import type { PlanSession } from './usePlanSession'

const RESIZE_DEBOUNCE_MS = 250

// `soon`, then `slow`: Stripe took the card, and its client is being made.
export type Settling = 'soon' | 'slow' | null

type PlanPaymentProps = {
    session: PlanSession
    workspaces: number
    trial: boolean
    endDate: string
    settling: Settling
    // What the last attempt left to say, over the button.
    problem: string | null
    onConfirming: (confirming: boolean) => void
    onConfirmed: () => void
    onReopen: () => void
}

export function PlanPayment({ session, workspaces, trial, endDate, settling, problem, onConfirming, onConfirmed, onReopen }: PlanPaymentProps) {
    const t = useTranslations('organization.newClient.checkout')
    const errorText = useErrorText()
    const money = useMoney()
    const { currency } = useCurrency()
    const checkout = useCheckout()
    const loaded = checkout.type === 'success' ? checkout.checkout : null
    const { sessionId } = session

    const [accepted, setAccepted] = useState(false)
    const [recordingTerms, setRecordingTerms] = useState(false)
    const [paying, setPaying] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [synced, setSynced] = useState(session.workspaces)
    const [resizing, setResizing] = useState(false)
    const [refusedCount, setRefusedCount] = useState<number | null>(null)
    const inFlight = useRef(false)
    const stale = synced !== workspaces
    const refused = refusedCount === workspaces

    // Stripe hands back a new `checkout` in the middle of an update, which runs this again: `inFlight` keeps the same
    // count from leaving twice, and `resizing` in the deps sends the one picked meanwhile once it lands.
    useEffect(() => {
        if (!loaded || !stale || refused || inFlight.current) return
        const timer = setTimeout(async () => {
            inFlight.current = true
            setResizing(true)
            const result = await loaded.runServerUpdate(async () => {
                const resized = await attempt(() => resizeOrganizationCheckoutAction(sessionId, workspaces))
                if (!resized.ok) throw new Error(errorText(resized))
            })
            inFlight.current = false
            setResizing(false)
            if (result.type === 'error') {
                setRefusedCount(workspaces)
                setError(result.error.message)
            } else {
                setSynced(workspaces)
                setError(null)
            }
        }, RESIZE_DEBOUNCE_MS)
        return () => clearTimeout(timer)
    }, [loaded, stale, refused, resizing, workspaces, sessionId, errorText])

    const formFailed = checkout.type === 'error' ? checkout.error.message : null
    useEffect(() => {
        if (formFailed) track('white_label_card_form_failed', { reason: formFailed })
    }, [formFailed])

    // Recorded when the box is ticked, never on the pay click: Safari only opens the Apple Pay sheet inside the tap
    // itself, so nothing may be awaited between that tap and `confirm`.
    const accept = async (checked: boolean) => {
        setAccepted(checked)
        if (!checked) return
        setRecordingTerms(true)
        setError(null)
        const recorded = await attempt(() => acceptOrganizationTermsAction(sessionId))
        setRecordingTerms(false)
        if (recorded.ok) return
        setAccepted(false)
        setError(errorText(recorded))
    }

    const pay = async (expressCheckoutConfirmEvent?: StripeExpressCheckoutElementConfirmEvent) => {
        if (!loaded || paying) return
        setPaying(true)
        setError(null)
        onConfirming(true)
        if (!trial) track('white_label_subscribe_clicked', { workspaces })
        const failure = await loaded.confirm({ redirect: 'if_required', expressCheckoutConfirmEvent }).then(
            result => (result.type === 'error' ? result.error.message : null),
            () => t('failed'),
        )
        setPaying(false)
        onConfirming(false)
        if (failure === null) return onConfirmed()
        track('white_label_client_failed', { stage: 'before_card', error_code: 'declined' })
        setError(failure)
    }

    const busy = paying || settling !== null
    const said = error ?? problem
    const blocked = !accepted ? t('termsMissing') : stale ? (refused ? t('tryAgain') : t('updating')) : undefined
    const held = !loaded || busy || resizing || stale || !accepted || recordingTerms
    const dueCents = trial ? 0 : (loaded?.total.total.minorUnitsAmount ?? whiteLabelMonthlyCents(workspaces, currency))

    return (
        <>
            <PayHeader title={trial ? t('trial') : t('dueTodayTitle')} amount={<UsdFlow cents={dueCents} />} unit={trial ? t('dueToday') : t('dueTodayTaxed')} />
            <PriceLine locked={busy} />
            <div className="mt-6">
                {formFailed ? <CardFormProblem onReopen={onReopen} /> : <StripePaymentFields wallet={{ onConfirm: event => void pay(event), disabledReason: held ? (blocked ?? t('wait')) : undefined }} />}
            </div>
            <PayFooter
                cta={trial ? t('start') : t('trialUsed.subscribe', { amount: money(dueCents) })}
                onClick={() => void pay()}
                loading={busy}
                disabled={held || !loaded?.canConfirm}
                disabledReason={blocked}
                footnote={trial ? t('footnote', { date: endDate }) : t('cancelAnytime')}
                error={
                    said && (
                        <>
                            {said}
                            {refused && (
                                <button type="button" onClick={() => setRefusedCount(null)} className="ms-1 text-foreground underline underline-offset-4">
                                    {t('tryAgain')}
                                </button>
                            )}
                        </>
                    )
                }
            >
                <TermsField accepted={accepted} disabled={!loaded || busy} onChange={checked => void accept(checked)} />
                {settling && (
                    <p role="status" className="text-sm text-pretty text-muted-foreground">
                        {settling === 'slow' ? t('slow') : t('confirming')}
                    </p>
                )}
            </PayFooter>
        </>
    )
}

function CardFormProblem({ onReopen }: { onReopen: () => void }) {
    const t = useTranslations('organization.newClient.checkout')
    return (
        <Alert variant="danger" animated={false} glow={false}>
            <CreditCardIcon />
            <AlertTitle>{t('cardForm.title')}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
                {t('cardForm.line')}
                <Button type="button" variant="outline" size="sm" onClick={onReopen}>
                    {t('tryAgain')}
                </Button>
            </AlertDescription>
        </Alert>
    )
}

const link = (path: string) =>
    function TermsLink(chunks: ReactNode) {
        return (
            <a href={landingUrl(path)} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4">
                {chunks}
            </a>
        )
    }
const TERMS_LINKS = { terms: link('/terms'), partner: link('/white-label-terms') }

function TermsField({ accepted, disabled, onChange }: { accepted: boolean; disabled: boolean; onChange: (accepted: boolean) => void }) {
    const t = useTranslations('organization.newClient.checkout')
    return (
        <label className="flex cursor-pointer items-start gap-3 text-sm text-muted-foreground">
            <Checkbox size="sm" checked={accepted} disabled={disabled} onCheckedChange={value => onChange(value === true)} className="mt-0.5 shrink-0" />
            <span>{t.rich('terms', TERMS_LINKS)}</span>
        </label>
    )
}
