import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { WHITE_CARD } from '../page/ConsolePage'

export function GettingStartedSkeleton() {
    return (
        <div aria-busy className="min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:px-8 sm:py-12">
                <header className="space-y-3">
                    <Skeleton className="h-10 w-64 rounded-lg sm:h-11" />
                    <Skeleton className="h-4 w-full max-w-lg" />
                </header>
                <div className="-mt-4 flex flex-col gap-4">
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-4 w-20" />
                        <Skeleton className="h-1.5 w-full rounded-full" />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        {[0, 1, 2, 3].map(card => (
                            <div key={card} className={cn(WHITE_CARD, 'overflow-hidden')}>
                                <Skeleton className="h-36 rounded-none" />
                                <div className="flex flex-col gap-2 p-5">
                                    <Skeleton className="h-5 w-36" />
                                    <Skeleton className="h-3.5 w-full" />
                                    <Skeleton className="h-3.5 w-2/3" />
                                    <Skeleton className="mt-6 h-11 w-full rounded-full" />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    )
}
