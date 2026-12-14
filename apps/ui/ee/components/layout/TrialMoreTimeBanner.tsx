'use client'

import { formatDate } from '@rerun/i18n/format'
import { GlassStatus } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { claimMoreTimeAction, readMoreTimeOfferAction } from '@/ee/actions/more-time.actions'
import type { MoreTimeOffer } from '@/ee/services/billing/more-time.service'
import { useErrorText } from '@/hooks/useErrorText'
import { CalendarClockIcon } from '@/lib/icons'
import { useSession } from '@/supabase/session/SessionProvider'

const HIDDEN_KEY = 'rerun:more-time-hidden'

type Offered = Extract<MoreTimeOffer, { offered: true }>

/**
 * The offer of a trial's last day, above the board: three more days for an owner who kept coming
 * back. Asked once per page load; "Not now" hides it for the rest of the tab's life.
 */
export function TrialMoreTimeBanner() {
    const { workspace } = useSession()
    const workspaceId = workspace?.id
    const trialing = workspace?.subscription_status === 'trialing'
    // Kept with the workspace it was read for: switching workspace shows nothing until its own answer.
    const [offer, setOffer] = useState<{ workspaceId: number; offer: Offered } | null>(null)

    useEffect(() => {
        if (!workspaceId || !trialing || sessionStorage.getItem(`${HIDDEN_KEY}:${workspaceId}`)) return
        let cancelled = false
        void readMoreTimeOfferAction().then(result => {
            if (!cancelled && result.offered) setOffer({ workspaceId, offer: result })
        })
        return () => {
            cancelled = true
        }
    }, [workspaceId, trialing])

    if (!workspaceId || offer?.workspaceId !== workspaceId) return null
    return (
        <TrialMoreTimeView
            days={offer.offer.days}
            onHide={() => {
                sessionStorage.setItem(`${HIDDEN_KEY}:${workspaceId}`, '1')
                setOffer(null)
            }}
        />
    )
}

export function TrialMoreTimeView({ days, onHide }: { days: number; onHide: () => void }) {
    const t = useTranslations('billing.moreTime')
    const locale = useLocale()
    const errorText = useErrorText()
    const [busy, setBusy] = useState(false)
    const [endsAt, setEndsAt] = useState<string | null>(null)

    const claim = async () => {
        if (busy) return
        setBusy(true)
        const result = await claimMoreTimeAction()
        setBusy(false)
        if (!result.ok) {
            toast.error(t('failed'), { description: errorText(result) })
            return
        }
        setEndsAt(result.endsAt)
    }

    return (
        <div className="shrink-0 px-2 pt-2 md:px-0 md:pt-0 md:pb-2">
            <Alert variant="brand" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3">
                {endsAt ? <GlassStatus size="xs" /> : <CalendarClockIcon className="size-4 shrink-0" />}
                <div className="min-w-0 flex-1 basis-56">
                    <AlertTitle>{endsAt ? t('addedTitle', { count: days }) : t('title')}</AlertTitle>
                    <AlertDescription>{endsAt ? t('addedDescription', { date: formatDate(endsAt, locale, { weekday: 'long', day: 'numeric', month: 'long' }) }) : t('description', { count: days })}</AlertDescription>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                    {endsAt ? (
                        <Button size="sm" variant="ghost" onClick={onHide}>
                            {t('close')}
                        </Button>
                    ) : (
                        <>
                            <Button size="sm" variant="ghost" disabled={busy} onClick={onHide}>
                                {t('notNow')}
                            </Button>
                            <Button size="sm" disabled={busy} onClick={() => void claim()}>
                                {t('claim', { count: days })}
                            </Button>
                        </>
                    )}
                </div>
            </Alert>
        </div>
    )
}
