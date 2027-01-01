'use client'

import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { BotIcon, CoinsIcon, DatabaseIcon } from '@/lib/icons'
import { docsUrl } from '@/lib/site'
import { cn } from '@/lib/utils'

export const CREDITS_DOCS = docsUrl('/billing#rerun-credits')

function CostRow({ icon, label, detail }: { icon: ReactNode; label: string; detail: string }) {
    const t = useTranslations('billing.layout.meter.info')
    return (
        <div className="flex items-center gap-2.5 px-1.5 py-1.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-popover-raised text-muted-foreground shadow-(--shadow-popover-raised) [&_svg]:size-3.5">{icon}</span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-foreground">{label}</span>
                <span className="block text-[11px] text-muted-foreground">{detail}</span>
            </span>
            <Badge size="xs" tone="neutral">
                {t('spends')}
            </Badge>
        </div>
    )
}

// What credits pay for, and nothing about what they do not: the brand's own AI and the paid data. The AI
// names no model: which one answers changes with the task and with each deploy. `children`: its link to the docs.
export function CreditsSummary({ className, children }: { className?: string; children?: ReactNode }) {
    const t = useTranslations('billing.layout.meter.info')
    return (
        <div className={cn('flex flex-col gap-3', className)}>
            <div className="flex items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand-text [&_svg]:size-4">
                    <CoinsIcon />
                </span>
                <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">{t('title')}</span>
                    <span className="block text-xs text-muted-foreground">{t('subtitle')}</span>
                </span>
            </div>
            <div className="flex flex-col rounded-lg bg-popover-sunken p-1">
                <CostRow icon={<BotIcon />} label={t('ownAi')} detail={t('bestModel')} />
                <CostRow icon={<DatabaseIcon />} label={t('paidData')} detail={t('paidDataDetail')} />
            </div>
            {children}
        </div>
    )
}
