'use client'

import { useTranslations } from 'next-intl'

import { Skeleton, SkeletonPanelRows } from '@/components/ui/skeleton'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { cn } from '@/lib/utils'

import { ConsolePage, WHITE_CARD } from '../page/ConsolePage'
import { Section } from '../parts'
import { ClientUsage } from './ClientUsage'

export function ClientSkeleton() {
    const t = useTranslations('organization')
    return (
        <ConsolePage
            title={<Skeleton className="h-10 w-64 max-w-full rounded-lg" />}
            icon={<Skeleton className="size-11 shrink-0 rounded-xl sm:size-13 sm:rounded-2xl" />}
            lead={<Skeleton className="h-5 w-56 max-w-full" />}
            back={{ label: t('workspaces.title'), href: CONSOLE_SECTIONS.workspaces!, always: true }}
            aside={
                <div className="flex w-full gap-2 sm:w-auto">
                    <Skeleton className="size-9 rounded-lg" />
                    <Skeleton className="h-9 rounded-lg max-sm:flex-1 sm:w-36" />
                </div>
            }
        >
            <div aria-busy className="flex flex-col gap-12">
                <div className={cn(WHITE_CARD, 'overflow-hidden')}>
                    <Skeleton className="h-64 rounded-none sm:h-80" />
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                        <Skeleton className="h-4 w-24" />
                        <Skeleton className="h-4 w-40" />
                    </div>
                </div>
                <Section title={t('credit.title')}>
                    <div className={cn(WHITE_CARD, '@container p-5')}>
                        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 @2xl:grid-cols-[17rem_minmax(0,1fr)]">
                            <div className="space-y-4">
                                <Skeleton className="h-10 w-28" />
                                <Skeleton className="h-4 w-32" />
                                <Skeleton className="h-9 w-full rounded-lg" />
                            </div>
                            <ClientUsage balance={null} usage={null} />
                        </div>
                    </div>
                </Section>
                <Section title={t('client.people.title')}>
                    <SkeletonPanelRows rows={3} leading className="p-0" />
                </Section>
            </div>
        </ConsolePage>
    )
}
