'use client'

import { track } from '@rerun/analytics/client'
import { SUPPORT_CHAT_ENABLED } from '@rerun/cloud/support'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect } from 'react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CONSOLE_SECTIONS, consoleSectionOf } from '@/ee/lib/organizations/console-routes'
import { openCrisp } from '@/lib/crisp'
import { RotateCwIcon, TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { ConsolePage, TaskCard, WHITE_CARD } from '../page/ConsolePage'

export function ConsolePageSkeleton() {
    return (
        <div aria-busy className="min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:px-8 sm:py-12">
                <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
                    <div className="w-full max-w-md space-y-3">
                        <Skeleton className="h-10 w-48 rounded-lg sm:h-11" />
                        <Skeleton className="h-4 w-full max-w-sm" />
                    </div>
                    <Skeleton className="h-9 w-32 rounded-lg" />
                </header>
                <div className={cn(WHITE_CARD, 'grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]')}>
                    <div className="space-y-4">
                        <Skeleton className="h-5 w-40" />
                        <Skeleton className="h-3.5 w-full max-w-xs" />
                        <Skeleton className="h-9 w-full rounded-lg" />
                        <Skeleton className="h-9 w-28 rounded-lg" />
                    </div>
                    <Skeleton className="h-56 rounded-xl max-lg:hidden" />
                </div>
                <div className="space-y-2.5">
                    <Skeleton className="h-4 w-32" />
                    <div className="space-y-px overflow-hidden rounded-xl">
                        {[0, 1, 2].map(row => (
                            <Skeleton key={row} className="h-14 rounded-none" />
                        ))}
                    </div>
                </div>
            </div>
        </div>
    )
}

// A page that could not load keeps its name, so the person knows where they are.
export function ConsoleFailed({ retry }: { retry: () => void }) {
    const t = useTranslations('organization')
    const section = consoleSectionOf(usePathname())
    const page = section ?? 'getting-started'
    useEffect(() => track('console_page_failed', { page }), [page])
    return (
        <ConsolePage title={section ? t(`nav.${section}`) : t('gettingStarted.title')}>
            <TaskCard title={t('failed.title')} line={t('failed.description')} info={<TriangleAlertIcon className="ms-1 size-4 text-warning" />}>
                <div className="flex flex-wrap gap-2">
                    <Button
                        onClick={() => {
                            track('console_retry_clicked', { page })
                            retry()
                        }}
                    >
                        <RotateCwIcon />
                        {t('failed.retry')}
                    </Button>
                    {SUPPORT_CHAT_ENABLED && (
                        <Button variant="ghost" onClick={() => openCrisp()}>
                            {t('failed.contact')}
                        </Button>
                    )}
                </div>
            </TaskCard>
        </ConsolePage>
    )
}

export function ConsoleMissing() {
    const t = useTranslations('organization')
    useEffect(() => track('console_workspace_not_found', {}), [])
    const href = CONSOLE_SECTIONS.workspaces!
    return (
        <ConsolePage title={t('missing.title')} lead={t('missing.description')} back={{ label: t('nav.workspaces'), href, always: true }}>
            <Button variant="outline" className="self-start" asChild>
                <Link href={href}>{t('missing.back')}</Link>
            </Button>
        </ConsolePage>
    )
}
