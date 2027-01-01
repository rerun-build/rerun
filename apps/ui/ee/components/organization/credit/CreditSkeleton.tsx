'use client'

import { PANEL_CARD } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { ConsolePage } from '../page/ConsolePage'
import { CARD_GRID } from './CreditCards'

export function CreditSkeleton() {
    const t = useTranslations('organization.credit')
    return (
        <ConsolePage title={t('title')} lead={<Skeleton className="h-4 w-72 max-w-full" />} aside={<Skeleton className="h-9 w-32 rounded-lg max-sm:w-full" />}>
            <Skeleton className="h-36 rounded-2xl sm:h-24 lg:h-16" />
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap gap-x-12 gap-y-4">
                    <Skeleton className="h-16 w-32 rounded-lg" />
                    <Skeleton className="h-16 w-32 rounded-lg" />
                </div>
                <Skeleton className="h-3 w-full rounded-full" />
            </div>
            <div className={CARD_GRID}>
                {['w-32', 'w-24', 'w-40'].map(width => (
                    <div key={width} className={cn(PANEL_CARD, 'flex flex-col overflow-hidden')}>
                        <Skeleton className="h-36 rounded-none" />
                        <div className="flex flex-col gap-3 px-4 py-3">
                            <div className="flex items-center gap-3">
                                <Skeleton className="size-9 shrink-0 rounded-lg" />
                                <div className="flex-1 space-y-1.5">
                                    <Skeleton className={cn('h-3.5 max-w-full', width)} />
                                    <Skeleton className="h-3 w-3/4" />
                                </div>
                            </div>
                            <Skeleton className="h-1 w-full" />
                            <Skeleton className="h-9 w-full rounded-lg" />
                        </div>
                    </div>
                ))}
            </div>
        </ConsolePage>
    )
}
