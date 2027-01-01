'use client'

import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'
import type { CreditBalance, CreditUsage } from '@/ee/lib/billing/credit-usage'

import { CreditsBars } from './CreditsBars'

// What a client spent its credits on. `null` while it is read.
export function ClientUsage({ balance, usage }: { balance: CreditBalance | null; usage: CreditUsage | null }) {
    const t = useTranslations('organization.usage')
    if (!balance || !usage)
        return (
            <div className="flex flex-col gap-3">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-36 w-full" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-4 w-56 max-w-full" />
            </div>
        )
    if (usage.bySource.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">{t('empty')}</p>
    return <CreditsBars balance={balance} usage={usage} />
}
