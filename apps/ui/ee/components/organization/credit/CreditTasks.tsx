'use client'

import { creditPriceCents, creditsFromUsd, ORGANIZATION_CREDIT_MIN_USD, TRIAL_DAYS } from '@rerun/contracts'
import { formatNumber, longDate } from '@rerun/i18n/format'
import { InfoHint, useCurrency } from '@rerun/ui/forms'
import { PANEL_CARD } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { CONSOLE_NEW_WORKSPACE } from '@/ee/lib/organizations/console-routes'
import { CoinsIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { WriteGuard } from '../frame/WriteGuard'
import { ClientCrew, clientBandStyle } from '../page/ClientBand'
import { TaskCard } from '../page/ConsolePage'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleWorkspace } from '../types'
import { useMoney } from '../useMoney'
import { useCreditLine } from './useCreditLine'

export function CreditsInfo() {
    const t = useTranslations('organization.credit')
    const locale = useLocale()
    const money = useMoney()
    const { currency } = useCurrency()
    return <InfoHint about={t('title')}>{t('info', { credits: formatNumber(creditsFromUsd(1), locale), price: money(creditPriceCents(1, currency)) })}</InfoHint>
}

export function FirstClientLink({ held, size, children }: { held: WriteGuard; size?: 'sm'; children: ReactNode }) {
    return (
        <Button asChild size={size} className="shrink-0 self-start sm:self-auto">
            <Link href={CONSOLE_NEW_WORKSPACE} onClick={held.guard(() => {})}>
                {children}
            </Link>
        </Button>
    )
}

export function FirstClientTask({ held, trial }: { held: WriteGuard; trial: boolean }) {
    const t = useTranslations('organization.credit.firstClient')
    return (
        <TaskCard title={t('title')} line={t('line')} side={<GhostCredits />} sideClassName="h-auto items-center justify-center py-8 sm:h-auto">
            <div className="flex flex-col items-start gap-3">
                <FirstClientLink held={held}>
                    <PlusIcon />
                    {t('action')}
                </FirstClientLink>
                {trial && <p className="text-xs text-muted-foreground">{t('trial', { days: TRIAL_DAYS })}</p>}
            </div>
        </TaskCard>
    )
}

function GhostCredits() {
    const t = useTranslations('organization.credit.firstClient')
    return (
        <div aria-hidden className="flex w-full max-w-72 flex-col gap-3">
            <div className={cn(PANEL_CARD, 'flex flex-col gap-2 p-3')}>
                <span className="text-xs text-muted-foreground">{t('ghostReserve')}</span>
                <span className="h-1.5 rounded-full bg-foreground/10" />
            </div>
            <div className={cn(PANEL_CARD, 'flex items-center gap-3 p-3')}>
                <span className="size-9 shrink-0 rounded-lg border border-dashed border-foreground/20" />
                <span className="min-w-0 flex-1 space-y-1">
                    <span className="block text-sm font-medium">{t('ghostClient')}</span>
                    <span className="block text-xs text-pretty text-muted-foreground">{t('ghostLine')}</span>
                </span>
            </div>
        </div>
    )
}

const TRIAL_STEPS = ['buy', 'give', 'spend'] as const

// Rerun's credits open with the plan: until then the test client runs on its own AI.
export function TrialTask({ workspace, endsAt, startPlan }: { workspace: ConsoleWorkspace; endsAt: string | null; startPlan: ReactNode }) {
    const t = useTranslations('organization.credit.trial')
    const locale = useLocale()
    const money = useMoney()
    const { currency } = useCurrency()
    const line = useCreditLine()(workspace)
    return (
        <TaskCard
            title={t('title')}
            info={<CreditsInfo />}
            line={t('line', { name: workspace.name })}
            sideClassName="h-auto sm:h-auto"
            side={
                <div className="@container m-auto flex w-full max-w-80 flex-col gap-4">
                    <div className="flex h-36 items-end justify-center overflow-hidden rounded-xl" style={clientBandStyle(workspace)}>
                        <ClientCrew workspace={workspace} />
                    </div>
                    <div className="flex items-center gap-3">
                        <SquareLogo name={workspace.name} iconUrl={workspace.iconUrl} />
                        <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{workspace.name}</p>
                            <p className="text-xs text-pretty text-muted-foreground">{line}</p>
                        </div>
                    </div>
                </div>
            }
        >
            <ol className="flex flex-col gap-2.5">
                {TRIAL_STEPS.map((step, index) => (
                    <li key={step} className="flex gap-3 text-sm text-pretty">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums">{formatNumber(index + 1, locale)}</span>
                        {t(`steps.${step}`, { price: money(creditPriceCents(ORGANIZATION_CREDIT_MIN_USD, currency)) })}
                    </li>
                ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3">
                {startPlan}
                {endsAt && <span className="text-xs text-muted-foreground">{t('wait', { date: longDate(endsAt, locale) })}</span>}
            </div>
        </TaskCard>
    )
}

export function ReserveEmptyTask({ waiting, onBuy }: { waiting: ConsoleWorkspace | null; onBuy: () => void }) {
    const t = useTranslations('organization.credit.buy')
    return (
        <TaskCard title={t('emptyTitle')} info={<CreditsInfo />} line={waiting ? t('emptyFor', { name: waiting.name }) : t('emptyBody')}>
            <Button onClick={onBuy} className="self-start">
                <CoinsIcon />
                {t('action')}
            </Button>
        </TaskCard>
    )
}
