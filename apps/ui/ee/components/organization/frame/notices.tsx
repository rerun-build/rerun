'use client'

import { track } from '@rerun/analytics/client'
import { SUPPORT_CHAT_ENABLED } from '@rerun/cloud/support'
import { longDate } from '@rerun/i18n/format'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, type ReactNode } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { BillingNotice } from '@/ee/lib/organizations/billing-notice'
import { openCrisp } from '@/lib/crisp'
import { ClockIcon, TriangleAlertIcon } from '@/lib/icons'

import type { OrganizationRole, SuspendedBy } from '../types'

const NOTICE_VARIANTS = { trialing: 'default', paymentDue: 'danger', canceling: 'warning', past_due: 'danger', ended: 'danger' } as const

function NoticeBar({ variant, icon, title, description, action }: { variant: 'default' | 'warning' | 'danger'; icon: ReactNode; title: string; description: string; action?: ReactNode }) {
    return (
        <motion.div {...MOTION.collapse} className="shrink-0 overflow-hidden">
            <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-8">
                <Alert variant={variant} beam={false} stripes className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3">
                    {icon}
                    <div className="relative min-w-0 flex-1 basis-56">
                        <AlertTitle>{title}</AlertTitle>
                        <AlertDescription>{description}</AlertDescription>
                    </div>
                    {action}
                </Alert>
            </div>
        </motion.div>
    )
}

// The free trial and its end, a payment to settle, a cancellation on its way, or a subscription that ended: said on
// every page, with the way to Billing for an Admin.
export function BillingNoticeBar({ notice, places, billingHref }: { notice: BillingNotice; places?: { taken: number; max: number }; billingHref?: string }) {
    const t = useTranslations('organization.billingNotice')
    const locale = useLocale()
    const values = { date: notice.date ? longDate(notice.date, locale) : '', taken: places?.taken ?? 0, max: places?.max ?? 0 }
    return (
        <NoticeBar
            variant={NOTICE_VARIANTS[notice.status]}
            icon={notice.status === 'trialing' ? <ClockIcon className="relative size-4 shrink-0 text-muted-foreground" /> : <TriangleAlertIcon className="relative size-4 shrink-0" />}
            title={t(`${notice.status}.title`, values)}
            description={t(`${notice.status}.description`, values)}
            action={
                billingHref && (
                    <Button variant="outline" size="sm" className="relative shrink-0" asChild>
                        <Link href={billingHref} onClick={() => notice.status === 'trialing' && track('org_billing_pay_now_clicked', { from: 'bar' })}>
                            {t(`${notice.status}.action`)}
                        </Link>
                    </Button>
                )
            }
        />
    )
}

// Paying lifts a suspension by billing, never one by Rerun's team: each says its own way out.
export function SuspendedBar({ by, role, adminName, email, billingHref }: { by: SuspendedBy; role: OrganizationRole; adminName: string | null; email: string | null; billingHref?: string }) {
    const t = useTranslations('organization.suspended')
    useEffect(() => track('console_suspended_seen', { cause: by, role: role === 'owner' ? 'admin' : 'member' }), [by, role])
    const admin = role === 'owner'
    const description = by === 'rerun' ? t(admin ? 'rerun.admin' : 'rerun.member') : admin ? t('billing.admin') : adminName ? t('billing.member', { name: adminName }) : t('billing.anyMember')
    return (
        <NoticeBar
            variant="warning"
            icon={<TriangleAlertIcon className="relative size-4 shrink-0" />}
            title={t('title')}
            description={description}
            action={
                by === 'billing' && billingHref ? (
                    <Button variant="outline" size="sm" className="relative shrink-0" asChild>
                        <Link href={billingHref} onClick={() => track('console_suspended_billing_clicked', {})}>
                            {t('toBilling')}
                        </Link>
                    </Button>
                ) : by === 'rerun' && admin && SUPPORT_CHAT_ENABLED ? (
                    <Button variant="outline" size="sm" className="relative shrink-0" onClick={() => openCrisp(email)}>
                        {t('contact')}
                    </Button>
                ) : undefined
            }
        />
    )
}
