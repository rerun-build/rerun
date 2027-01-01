'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import type { Refusal } from '@/hooks/useErrorText'

type Asked = { amount: string; answer: (confirmed: boolean) => void }

type Answered = { ok: true } | ({ ok: false } & Refusal)

// An add-on beyond what the free trial holds ends it. The server refuses it with the amount the first
// invoice charges; once the agency confirms, the same change goes again with `endTrial`. Declined, the
// refusal comes back as it is, and says why nothing changed.
export function useTrialEndConfirm(): { confirmTrialEnd: <Result extends Answered>(change: (endTrial: boolean) => Promise<Result>) => Promise<Result>; dialog: ReactNode } {
    const t = useTranslations('organization.trialEnd')
    const [asked, setAsked] = useState<Asked | null>(null)

    const confirmTrialEnd = async <Result extends Answered>(change: (endTrial: boolean) => Promise<Result>): Promise<Result> => {
        const first = await change(false)
        const answered: Answered = first
        if (answered.ok || answered.code !== 'organizationTrialEnds') return first
        const amount = String(answered.params?.amount ?? '')
        const confirmed = await new Promise<boolean>(answer => setAsked({ amount, answer }))
        return confirmed ? change(true) : first
    }

    const close = (confirmed: boolean) => {
        if (asked) track('org_trial_end_confirmed', { accepted: confirmed })
        asked?.answer(confirmed)
        setAsked(null)
    }

    const dialog = (
        <ConfirmDialog
            open={asked !== null}
            onOpenChange={open => !open && close(false)}
            title={t('title')}
            description={t('description', { amount: asked?.amount ?? '' })}
            confirmLabel={t('confirm', { amount: asked?.amount ?? '' })}
            confirmVariant="default"
            onConfirm={() => close(true)}
        />
    )
    return { confirmTrialEnd, dialog }
}
