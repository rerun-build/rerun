'use client'

import { SUPPORT_CHAT_ENABLED } from '@rerun/cloud/support'
import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { openCrisp } from '@/lib/crisp'
import { TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { WriteGuard } from '../frame/WriteGuard'
import { KeepButton, PayInvoiceButton, RenewButton } from './BillingButtons'
import type { BillingActions } from './types'
import type { BillingFacts, StripeBilling } from './useBillingFacts'

type StateNoticeProps = { billing: StripeBilling; facts: BillingFacts; actions: BillingActions; held: WriteGuard; viewerEmail: string | null }

type Notice = { tone: 'danger' | 'warning'; title: string; body: ReactNode; action?: ReactNode }

function useStateNotice({ billing, facts, actions, held, viewerEmail }: StateNoticeProps): Notice | null {
    const t = useTranslations('organization.billing')
    const tNotice = useTranslations('organization.billingNotice.paymentDue')
    const tSuspended = useTranslations('organization.suspended')
    // Suspended by Rerun's team: paying or subscribing again would not lift it.
    if (billing.heldByRerun)
        return {
            tone: 'warning',
            title: tSuspended('title'),
            body: tSuspended('rerun.admin'),
            action: SUPPORT_CHAT_ENABLED && (
                <Button size="sm" variant="outline" onClick={() => openCrisp(viewerEmail)}>
                    {tSuspended('contact')}
                </Button>
            ),
        }
    switch (billing.status) {
        case 'past_due':
            return { tone: 'danger', title: t('tasks.past_due.title'), body: t('tasks.past_due.line'), action: <PayInvoiceButton billing={billing} actions={actions} /> }
        case 'paymentDue':
            return { tone: 'danger', title: tNotice('title'), body: tNotice('description'), action: <PayInvoiceButton billing={billing} actions={actions} /> }
        case 'canceling':
            return { tone: 'warning', title: t('keepLead', { date: facts.date(billing.cancelAt) }), body: facts.calendar?.hint, action: <KeepButton actions={actions} held={held} /> }
        case 'ended':
            return {
                tone: 'danger',
                title: t('tasks.ended.title'),
                body: billing.deletionAt && (
                    <>
                        {t('tasks.ended.line', { date: facts.date(billing.deletionAt) })} {t('renewLead', { count: facts.renewSeats, amount: facts.renewAmount, date: facts.date(billing.deletionAt) })}
                    </>
                ),
                action: <RenewButton actions={actions} seats={facts.renewSeats} />,
            }
        default:
            return null
    }
}

// A payment to settle, a plan that stops or that ended, said once at the top with its way out.
export function StateNotice(props: StateNoticeProps) {
    const notice = useStateNotice(props)
    if (!notice) return null
    const danger = notice.tone === 'danger'
    return (
        <Appear preset="drop">
            <div role="status" className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl px-4 py-3', danger ? 'bg-destructive/10' : 'bg-warning/10')}>
                <TriangleAlertIcon className={cn('size-4 shrink-0', danger ? 'text-destructive' : 'text-warning')} />
                <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm font-medium text-pretty">{notice.title}</p>
                    {notice.body && <p className="text-sm text-pretty text-muted-foreground">{notice.body}</p>}
                </div>
                {notice.action}
            </div>
        </Appear>
    )
}
