'use client'

import { AUTO_TOP_UP_MAX_BATCH, AUTO_TOP_UP_MAX_THRESHOLD, tieredMonthlyCents, WHITE_LABEL_SELF_SERVE_MAX, type WhiteLabelStripeTier } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import { Alert, AlertDescription } from '@/components/ui/alert'
import type { AutoTopUp, AutoTopUpRule } from '@/ee/lib/billing/auto-top-up'
import { TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { CountStepper } from '../CountStepper'
import { AmountLine } from '../parts'
import { useMoney } from '../useMoney'
import type { AutoTopUpDraft } from './useAutoTopUpDraft'

type AutoTopUpBounds = Record<keyof AutoTopUpRule, { min: number; max: number }>

function boundsOf({ seats, saved }: AutoTopUpDraft): AutoTopUpBounds {
    return { threshold: { min: 0, max: AUTO_TOP_UP_MAX_THRESHOLD }, batch: { min: 1, max: AUTO_TOP_UP_MAX_BATCH }, max: { min: Math.min(seats + 1, saved.max, WHITE_LABEL_SELF_SERVE_MAX), max: WHITE_LABEL_SELF_SERVE_MAX } }
}

export function useAutoTopUpSummary() {
    const t = useTranslations('organization.autoTopUp')
    return ({ enabled, threshold, batch, max }: AutoTopUp) => (enabled ? t('summary', { left: threshold, batch, max }) : t('description'))
}

export function RuleRows({ draft }: { draft: AutoTopUpDraft }) {
    const t = useTranslations('organization.autoTopUp')
    const bounds = boundsOf(draft)
    const field = (key: keyof AutoTopUpRule, label: string) => (
        <div className="flex items-center justify-between gap-4">
            <label htmlFor={`auto-top-up-${key}`} className="min-w-0 text-sm text-pretty">
                {label}
            </label>
            <CountStepper id={`auto-top-up-${key}`} value={draft.rule[key]} {...bounds[key]} disabled={draft.saving} labels={{ fewer: t('fewer', { field: label }), more: t('more', { field: label }) }} onChange={value => draft.set({ [key]: value })} />
        </div>
    )
    return (
        <div className="space-y-2.5">
            {field('threshold', t('left'))}
            {field('batch', t('batch'))}
            {field('max', t('max'))}
        </div>
    )
}

// What the rule commits to: the price after the next purchase, and the most it can ever reach.
export function RuleCost({ draft, tiers, addOnsCents, className }: { draft: AutoTopUpDraft; tiers: WhiteLabelStripeTier[] | null; addOnsCents: number; className?: string }) {
    const t = useTranslations('organization.autoTopUp')
    const money = useMoney()
    const perMonth = (seats: number) => (tiers ? t('perMonth', { amount: money(tieredMonthlyCents(tiers, seats) + addOnsCents) }) : '')
    if (!tiers) return null
    return (
        <dl className={cn('space-y-1.5 text-sm', className)}>
            {draft.nextSeats > draft.seats && <AmountLine label={t('next', { count: draft.nextSeats })} value={perMonth(draft.nextSeats)} />}
            <AmountLine label={t('ceiling', { count: draft.rule.max })} value={perMonth(draft.rule.max)} />
        </dl>
    )
}

export function RuleNotice({ draft }: { draft: AutoTopUpDraft }) {
    const t = useTranslations('organization.autoTopUp')
    const text = draft.paused ? t('paused') : draft.limitReached && !draft.changed ? t('limit', { max: draft.saved.max }) : null
    return (
        <Appear preset="collapse" show={text !== null} initial={false}>
            <Alert variant={draft.paused ? 'danger' : 'warning'} animated={false} glow={false}>
                <TriangleAlertIcon />
                <AlertDescription>{text}</AlertDescription>
            </Alert>
        </Appear>
    )
}

export function useSaveLabel(draft: AutoTopUpDraft): string {
    const t = useTranslations('organization.autoTopUp')
    const money = useMoney()
    const paying = draft.buysNow && draft.dueNowCents !== null ? { amount: money(draft.dueNowCents) } : null
    if (!draft.saved.enabled) return paying ? t('turnOnPaying', paying) : t('turnOn')
    if (draft.paused) return paying ? t('resumePaying', paying) : t('resume')
    return paying ? t('savePaying', paying) : t('save')
}

export function useSaveReason(draft: AutoTopUpDraft): string | undefined {
    const t = useTranslations('organization.seats')
    if (!draft.buysNow || draft.dueNowCents !== null) return undefined
    return draft.quoteFailed ? t('quoteFailed') : t('quoting')
}

export function BuysNow({ draft }: { draft: AutoTopUpDraft }) {
    const t = useTranslations('organization.autoTopUp')
    return (
        <Appear preset="collapse" show={draft.buysNow} initial={false}>
            <p className="text-sm text-pretty">{t('buysNow', { left: draft.left, count: draft.nextSeats - draft.seats })}</p>
        </Appear>
    )
}
