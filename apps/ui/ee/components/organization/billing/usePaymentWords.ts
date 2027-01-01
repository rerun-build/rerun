import { formatAmount, WHITE_LABEL_TRIAL_WORKSPACES, type Currency, type OrganizationPayment, type OrganizationPaymentAddOn, type OrganizationPaymentPlan, type OrganizationPaymentWhat } from '@rerun/contracts'
import { formatDate, formatList, formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

import { billingDate } from '@/ee/components/dialogs/billing/tiles/bits'
import { cardBrandName } from '@/ee/lib/billing/card-brand'
import { appInfo } from '@/lib/apps/catalog'

// The payment to come, told by the plan itself: Stripe has no invoice of it yet, so no tax either.
export type UpcomingPayment = { at: string; cents: number; currency: Currency; seats: number; afterTrial: boolean }

export function isOwed({ kind, status }: OrganizationPayment): boolean {
    return kind === 'payment' && (status === 'failed' || status === 'retrying')
}

const UNDONE = { trialStart: 'other', firstMonth: 'plan', plan: 'plan', addOns: 'plan', planChange: 'plan', credits: 'credits', apps: 'apps', other: 'other' } as const satisfies Record<OrganizationPaymentWhat['kind'], string>

const stopsClients = ({ kind }: OrganizationPaymentWhat) => kind === 'plan' || kind === 'firstMonth'

// What a line of the history says: its name, and what it was for or what went wrong.
export function usePaymentWords() {
    const t = useTranslations('organization.billing.history')
    const tCard = useTranslations('organization.billing')
    const tSize = useTranslations('billing.machine.sizes')
    const locale = useLocale()
    const date = (iso: string) => billingDate(iso, locale)

    const addOn = (added: OrganizationPaymentAddOn) => {
        if (added.kind === 'workspaces') return t('addOn.workspaces', { count: added.quantity })
        if (added.kind === 'app') return t('addOn.app', { count: added.quantity, app: appInfo(added.app).name })
        return t('addOn.machine', { count: added.quantity, size: tSize(added.size) })
    }
    const planDetail = ({ workspaces, proApps, machines }: OrganizationPaymentPlan) => t(proApps && machines ? 'planAppsMachines' : proApps ? 'planApps' : machines ? 'planMachines' : 'planDetail', { count: workspaces })

    const nameOf = (what: OrganizationPaymentWhat): string => {
        switch (what.kind) {
            case 'trialStart':
            case 'firstMonth':
            case 'planChange':
                return t(what.kind)
            case 'plan':
                return t('plan', { month: formatDate(what.from, locale, { month: 'long' }) })
            case 'addOns':
                return t('addOns', { addOns: formatList(what.addOns.map(addOn), locale) })
            case 'credits':
                return t('credits', { credits: formatNumber(what.credits, locale) })
            case 'apps':
                return t(`apps.${what.pack}.${what.interval}`)
            case 'other':
                return what.label ?? t('other')
        }
    }
    const purposeOf = (what: OrganizationPaymentWhat): string | null => {
        switch (what.kind) {
            case 'trialStart':
                return t('trialStartDetail', { count: WHITE_LABEL_TRIAL_WORKSPACES, days: what.days })
            case 'firstMonth':
                return t('firstMonthDetail', { count: what.workspaces, from: date(what.from), to: date(what.to) })
            case 'plan':
                return planDetail(what)
            case 'addOns':
                return t('addOnsDetail')
            case 'planChange':
                return t('planChangeDetail')
            case 'credits':
                return t('creditsDetail')
            case 'apps':
                return what.setup ? t('appsSetup') : t(`appsDetail.${what.pack}`)
            case 'other':
                return null
        }
    }
    const refusalOf = ({ what, status, retryAt, payUrl }: OrganizationPayment): string => {
        if (status === 'retrying' && retryAt) return t('retry', { date: date(retryAt) })
        if (!payUrl || !stopsClients(what)) return t('refused')
        return t(what.kind === 'firstMonth' ? 'refusedRestart' : 'refusedKeep')
    }

    return {
        t,
        date,
        title: ({ kind, what }: OrganizationPayment) => (kind === 'payment' ? nameOf(what) : t(`${kind === 'refund' ? 'refund' : 'credited'}.${UNDONE[what.kind]}`)),
        detail: (payment: OrganizationPayment) => (payment.kind === 'refund' ? t('refundDetail') : payment.kind === 'credit' ? t('creditedDetail') : isOwed(payment) ? refusalOf(payment) : purposeOf(payment.what)),
        amount: ({ cents, currency }: Pick<OrganizationPayment, 'cents' | 'currency'>) => formatAmount(cents, currency, locale),
        card: ({ card }: OrganizationPayment) => card && tCard('card', { cardBrand: cardBrandName(card.brand), last4: card.last4 }),
        upcomingTitle: ({ afterTrial }: UpcomingPayment) => t(afterTrial ? 'nextAfterTrial' : 'next'),
        upcomingDetail: ({ at, seats, afterTrial }: UpcomingPayment) => (afterTrial ? t('nextAfterTrialOn', { date: date(at) }) : t('nextOn', { date: date(at), count: seats })),
    }
}

export type PaymentWords = ReturnType<typeof usePaymentWords>
