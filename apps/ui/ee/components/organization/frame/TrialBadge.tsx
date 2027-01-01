'use client'

import { track } from '@rerun/analytics/client'
import { longDate } from '@rerun/i18n/format'
import { useClientValue } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'

import { TooltipLabeled } from '@/components/ui/tooltip'
import { daysLeft } from '@/ee/components/dialogs/billing/tiles/account'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'

// Right of the person at the foot of the rail, while the free trial runs.
export function TrialBadge({ endsAt }: { endsAt: string }) {
    const t = useTranslations('organization.trialBadge')
    const locale = useLocale()
    const days = useClientValue(() => daysLeft(endsAt, Date.now()), null)
    if (days === null) return null
    const label = t('tooltip', { days, date: longDate(endsAt, locale) })
    return (
        <TooltipLabeled label={label}>
            <Link
                href={CONSOLE_SECTIONS.billing!}
                aria-label={label}
                onClick={() => track('white_label_trial_badge_clicked', { days_left: days })}
                className="-ms-1 flex h-5 shrink-0 items-center rounded-[0.3125rem] px-1 text-[0.6875rem] leading-none font-medium text-muted-foreground tabular-nums ring-1 ring-border transition-colors duration-(--motion-fast) ease-standard ring-inset hover:bg-accent hover:text-foreground"
            >
                {days <= 1 ? t('today') : t('label', { days })}
            </Link>
        </TooltipLabeled>
    )
}
