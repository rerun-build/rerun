'use client'

import { PANEL_CARD } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { ConsolePage } from '../page/ConsolePage'
import { CARD_GRID } from './TemplateCard'

export function TemplatesSkeleton() {
    const t = useTranslations('organization.templates')
    return (
        <ConsolePage title={t('title')} lead={<Skeleton className="h-4 w-64 max-w-full" />} aside={<Skeleton className="h-9 w-48 rounded-lg max-sm:w-full" />}>
            <div className="flex flex-col gap-4">
                <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3 w-64 max-w-full" />
                </div>
                <div className={CARD_GRID}>
                    {['w-32', 'w-24', 'w-40'].map(width => (
                        <div key={width} className={cn(PANEL_CARD, 'flex flex-col overflow-hidden')}>
                            <Skeleton className="h-40 rounded-none" />
                            <div className="flex flex-col gap-3 px-4 py-3.5">
                                <Skeleton className={cn('h-3.5 max-w-full', width)} />
                                <div className="space-y-1.5">
                                    <Skeleton className="h-3 w-full" />
                                    <Skeleton className="h-3 w-2/3" />
                                </div>
                                <Skeleton className="h-3 w-24" />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </ConsolePage>
    )
}
