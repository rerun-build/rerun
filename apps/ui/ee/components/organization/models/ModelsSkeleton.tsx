'use client'

import { PANEL_CARD } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { ConsolePage } from '../page/ConsolePage'

export function ModelsSkeleton() {
    const t = useTranslations('organization.models')
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            <div aria-busy className="flex flex-col gap-10">
                {[2, 1].map(rows => (
                    <div key={rows} className="flex flex-col gap-2.5">
                        <div className="flex items-center justify-between gap-3">
                            <Skeleton className="h-4 w-36" />
                            <Skeleton className="h-8 w-32 rounded-lg" />
                        </div>
                        <div className={cn(PANEL_CARD, 'overflow-hidden')}>
                            {Array.from({ length: rows }, (_, row) => (
                                <div key={row} className="flex items-start gap-3 border-t border-border/60 p-4 first:border-t-0">
                                    <Skeleton className="size-8 shrink-0 rounded-lg" />
                                    <div className="min-w-0 flex-1 space-y-2">
                                        <Skeleton className="h-3.5 w-40 max-w-full" />
                                        <Skeleton className="h-3 w-56 max-w-full" />
                                        {rows > 1 && <Skeleton className="h-7 w-full max-w-md rounded-md" />}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </ConsolePage>
    )
}
