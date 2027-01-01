import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { WHITE_CARD } from '../page/ConsolePage'

const CHIP_WIDTHS = ['w-16', 'w-16', 'w-24', 'w-20', 'w-24', 'w-16', 'w-24']

export function ExpertSkeleton() {
    return (
        <div aria-busy className="min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:px-8 sm:py-12">
                <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
                    <div className="w-full max-w-2xl space-y-3">
                        <Skeleton className="h-5 w-32" />
                        <Skeleton className="h-10 w-full max-w-md rounded-lg sm:h-11" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-2/3" />
                    </div>
                    <Skeleton className="h-8 w-full rounded-lg sm:w-44" />
                </header>
                <div className="-mt-4 flex flex-col gap-6">
                    <div className={cn(WHITE_CARD, 'flex flex-col gap-5 p-5 sm:flex-row sm:gap-6 sm:p-6')}>
                        <Skeleton className="size-24 shrink-0 rounded-full" />
                        <div className="min-w-0 flex-1 space-y-3">
                            <Skeleton className="h-5 w-56" />
                            <Skeleton className="h-4 w-full max-w-md" />
                            <div className="flex flex-wrap gap-1.5">
                                {CHIP_WIDTHS.map((width, index) => (
                                    <Skeleton key={index} className={cn('h-6 rounded-full', width)} />
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className={cn(WHITE_CARD, 'overflow-hidden')}>
                        <Skeleton className="h-40 rounded-none sm:h-56" />
                        <div className="px-4 pb-6 sm:px-8 sm:pb-8">
                            <Skeleton className="relative -mt-12 size-24 rounded-2xl ring-4 ring-background sm:-mt-14 sm:size-28" />
                            <Skeleton className="mt-4 h-8 w-56" />
                            <Skeleton className="mt-2 h-5 w-full max-w-sm" />
                            <div className="mt-9 grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
                                <div className="space-y-4">
                                    <Skeleton className="h-6 w-32" />
                                    <Skeleton className="aspect-video max-w-2xl rounded-xl" />
                                </div>
                                <Skeleton className="h-52 rounded-2xl" />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
