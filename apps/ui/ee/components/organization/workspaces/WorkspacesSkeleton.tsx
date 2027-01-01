'use client'

import { PANEL_CARD } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { CARD_GRID } from '../credit/CreditCards'
import { ConsolePage } from '../page/ConsolePage'

export function WorkspacesSkeleton() {
    const t = useTranslations('organization.workspaces')
    return (
        <ConsolePage
            title={t('title')}
            lead={<Skeleton className="h-4 w-72 max-w-full" />}
            aside={
                <div className="flex w-full flex-wrap items-end gap-x-6 gap-y-4 sm:w-auto">
                    <div className="flex basis-full flex-col gap-2 sm:w-52 sm:basis-auto">
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-1 w-full rounded-full" />
                    </div>
                    <Skeleton className="h-9 w-36 rounded-lg max-sm:w-full" />
                </div>
            }
        >
            <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <Skeleton className="h-7 w-96 max-w-full rounded-lg" />
                    <Skeleton className="h-8 w-full rounded-lg lg:w-64" />
                </div>
                <div className={CARD_GRID}>
                    {['w-32', 'w-24', 'w-40'].map(width => (
                        <div key={width} className={cn(PANEL_CARD, 'flex flex-col overflow-hidden')}>
                            <Skeleton className="h-40 rounded-none" />
                            <div className="flex min-h-16 items-center gap-3 px-4 py-3">
                                <Skeleton className="size-9 shrink-0 rounded-lg" />
                                <div className="flex-1 space-y-1.5">
                                    <Skeleton className={cn('h-3.5 max-w-full', width)} />
                                    <Skeleton className="h-3 w-3/4" />
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </ConsolePage>
    )
}
