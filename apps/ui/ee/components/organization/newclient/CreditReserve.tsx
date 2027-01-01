'use client'

import type { AiProfile } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { FILL } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { CountFlow } from '@/ee/components/dialogs/billing/parts'
import { LockIcon, TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { creditChoices, type ClientDraft } from './draft'

type CreditReserveProps = {
    client: string
    credits: number
    // Whole credits.
    reserve: number
    // No plan is paid yet: credits cannot be bought, nor given.
    locked: boolean
    profile: AiProfile | undefined
    onChange: (change: Partial<ClientDraft>) => void
}

// The reserve drawn whole, the client's share of it in the brand's colour, and the amounts to start with.
export function CreditReserve({ client, credits, reserve, locked, profile, onChange }: CreditReserveProps) {
    const t = useTranslations('organization.newClient.credits')
    const locale = useLocale()
    const name = client.trim() || t('thisClient')
    const share = reserve > 0 ? (credits / reserve) * 100 : 0
    const amounts = (
        <div role="radiogroup" aria-label={t('title')} className="flex flex-wrap gap-1.5">
            {creditChoices(reserve).map(amount => {
                const picked = credits === amount
                return (
                    <Button key={amount} type="button" role="radio" aria-checked={picked} disabled={locked} variant={picked && !locked ? 'default' : 'outline'} size="sm" className="tabular-nums" onClick={() => onChange({ credits: amount })}>
                        {amount === 0 ? t('none') : formatNumber(amount, locale)}
                    </Button>
                )
            })}
        </div>
    )
    return (
        <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground tabular-nums">{t('reserve', { credits: formatNumber(reserve, locale) })}</p>
            <div role="progressbar" aria-label={t('forClient', { client: name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)} className="h-3 overflow-hidden rounded-full bg-muted">
                <motion.div {...FILL} animate={{ width: `${share}%` }} className="h-full rounded-full bg-brand" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
                <Share dot="bg-brand" label={t('forClient', { client: name })} credits={credits} />
                <Share dot="bg-muted-foreground/30" label={t('left')} credits={reserve - credits} />
            </div>
            {locked ? (
                <TooltipDisabledReason reason={t('locked')} className="block w-full">
                    {amounts}
                </TooltipDisabledReason>
            ) : (
                amounts
            )}
            {locked ? (
                <Note icon={<LockIcon />}>
                    <span className="font-medium text-foreground">{t('locked')}</span> {t('lockedLine')}
                </Note>
            ) : (
                reserve === 0 && <Note>{t('emptyReserve')}</Note>
            )}
            {!locked && credits === 0 && profile?.levels.some(level => level.keyId === null) && (
                <p role="status" className="flex items-start gap-2 text-xs text-pretty text-warning">
                    <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
                    {t('noneWithCredit')}
                </p>
            )}
        </div>
    )
}

function Share({ dot, label, credits }: { dot: string; label: string; credits: number }) {
    return (
        <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', dot)} />
            <span className="truncate text-muted-foreground">{label}</span>
            <span className="font-medium tabular-nums">
                <CountFlow value={credits} />
            </span>
        </span>
    )
}

function Note({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
    return (
        <p className="flex items-start gap-2 text-sm text-pretty text-muted-foreground [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0">
            {icon}
            <span>{children}</span>
        </p>
    )
}
