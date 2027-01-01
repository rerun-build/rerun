import { StepperBar } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { PAGE_TITLE, WHITE_CARD } from '../page/ConsolePage'

export function NewClientSkeleton() {
    const t = useTranslations('organization.newClient.steps')
    return (
        <div aria-busy className="min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 pt-8 sm:px-8 sm:pt-12">
                <header className="flex flex-col gap-6 pb-3">
                    <StepperBar count={3} current={0} groups={(['client', 'regions', 'ai'] as const).map(id => ({ label: t(`${id}.label`), count: 1 }))} />
                    <div className="space-y-3">
                        <h1 className={PAGE_TITLE}>{t('client.title')}</h1>
                        <Skeleton className="h-4 w-full max-w-sm" />
                    </div>
                </header>
                <div className={cn(WHITE_CARD, 'flex flex-col gap-5 rounded-[1.75rem] p-5 sm:p-7')}>
                    <Skeleton className="h-5 w-16" />
                    <div className="flex items-start gap-4">
                        <Skeleton className="size-16 rounded-2xl" />
                        <div className="flex flex-1 flex-col gap-2">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-8 w-full" />
                        </div>
                    </div>
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-8 w-full" />
                </div>
            </div>
        </div>
    )
}
