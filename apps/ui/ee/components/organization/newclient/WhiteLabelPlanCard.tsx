'use client'

import { whiteLabelMonthlyCents } from '@rerun/contracts'
import { InfoHint, useCurrency } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'

import { Icon } from '@/components/ui/icon'
import { UsdFlow } from '@/ee/components/dialogs/billing/parts'
import { Building2, EyeIcon, KeyIcon, LayersIcon, Megaphone, Palette, UsersIcon, WalletIcon } from '@/lib/icons'

import { WorkspacesPicker } from '../start/WorkspacesPicker'
import { useMoney } from '../useMoney'

const ROWS = [
    { id: 'brand', icon: Palette, info: true },
    { id: 'clients', icon: Building2, info: false },
    { id: 'buildOnce', icon: LayersIcon, info: false },
    { id: 'unlimited', icon: UsersIcon, info: false },
    { id: 'access', icon: EyeIcon, info: true },
    { id: 'ai', icon: KeyIcon, info: true },
    { id: 'resell', icon: WalletIcon, info: false },
    { id: 'expert', icon: Megaphone, info: true },
] as const

type WhiteLabelPlanCardProps = { workspaces: number; trial: boolean; endDate: string; onWorkspaces: (count: number) => void }

// What the plan is, for how many clients, and what it costs: the trial's $0 beside the price it leads to.
export function WhiteLabelPlanCard({ workspaces, trial, endDate, onWorkspaces }: WhiteLabelPlanCardProps) {
    const t = useTranslations('organization.newClient.plan')
    const { currency } = useCurrency()
    const monthlyCents = whiteLabelMonthlyCents(workspaces, currency)
    const amount = useMoney()(monthlyCents)
    return (
        <div className="flex flex-col gap-3.5 rounded-[1.5rem] bg-background/60 p-5 ring-1 ring-border">
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
                <div className="min-w-0 space-y-0.5">
                    <p className="text-base font-semibold tracking-[-0.02em]">{t('name')}</p>
                    <p className="text-xs text-pretty text-muted-foreground [@media(max-height:740px)]:hidden">{t('line')}</p>
                </div>
                <div className="space-y-1 sm:text-end">
                    <p className="flex items-baseline gap-2 sm:justify-end">
                        <span className="text-3xl leading-none font-semibold tracking-[-0.04em] tabular-nums">
                            <UsdFlow cents={trial ? 0 : monthlyCents} />
                        </span>
                        {trial ? (
                            // A drawn strike: `line-through` does not reach NumberFlow's inline-block digits.
                            <span className="relative text-base text-muted-foreground tabular-nums after:absolute after:inset-x-0 after:top-1/2 after:h-px after:bg-current">
                                <UsdFlow cents={monthlyCents} />
                            </span>
                        ) : (
                            <span className="text-sm text-muted-foreground">{t('perMonth')}</span>
                        )}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-muted-foreground sm:justify-end">
                        {trial ? t('trialPrice', { date: endDate, amount }) : t('billedMonthly')}
                        {trial && <InfoHint about={t('trialEnd')}>{t('trialEndInfo', { date: endDate, amount, count: workspaces })}</InfoHint>}
                    </p>
                </div>
            </div>
            <div className="flex flex-col gap-2.5 border-t border-border/60 pt-4">
                <WorkspacesPicker id="checkout-workspaces" question={t('workspaces')} workspaces={workspaces} onChange={onWorkspaces} />
                {trial && <p className="text-xs text-pretty text-muted-foreground">{t('trialWorkspace')}</p>}
            </div>
            <ul aria-label={t('included')} className="grid gap-x-5 gap-y-1 border-t border-border/60 pt-4 sm:grid-cols-[1fr_1.2fr]">
                {ROWS.map(({ id, icon, info }) => (
                    <li key={id} className="flex min-w-0 items-center gap-2.5 text-[0.8125rem] leading-snug font-medium tracking-[-0.01em]">
                        <Icon size="sm" icon={icon} />
                        <span className="min-w-0">
                            {t(id)}
                            {info && (
                                <span className="ms-0.5 inline-flex align-middle">
                                    <InfoHint about={t(`${id}InfoTitle`)}>{t(`${id}Info`)}</InfoHint>
                                </span>
                            )}
                        </span>
                    </li>
                ))}
            </ul>
        </div>
    )
}
