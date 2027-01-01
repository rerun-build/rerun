'use client'

import { SkeletonPanelRows } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'

import { ConsolePage } from '../page/ConsolePage'

export function BillingSkeleton() {
    const t = useTranslations('organization.billing')
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            <div className="@container flex flex-col gap-4">
                <Skeleton className="h-72 rounded-2xl" />
                <div className="grid gap-3 @lg:grid-cols-2">
                    <Skeleton className="h-44 rounded-xl" />
                    <Skeleton className="h-44 rounded-xl" />
                </div>
                <SkeletonPanelRows rows={1} className="p-0" />
                <SkeletonPanelRows rows={3} badge className="p-0 pt-2" />
            </div>
        </ConsolePage>
    )
}
