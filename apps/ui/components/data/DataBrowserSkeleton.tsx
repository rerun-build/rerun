import { Skeleton, SkeletonTable } from '@/components/ui/skeleton'

export function SkeletonGrid() {
    return (
        <div className="px-4 @3xl:px-0">
            <SkeletonTable rows={10} cols={5} className="[&>div]:h-9 [&>div]:items-center" />
        </div>
    )
}

export function DataBrowserSkeleton() {
    return (
        <div className="@container flex h-full flex-col">
            <div className="px-4 pt-5 @3xl:px-12 @3xl:pt-10">
                <Skeleton className="mb-3 hidden size-10 rounded-lg @3xl:block" />
                <Skeleton className="h-6 w-48 @3xl:h-8" />
                <Skeleton className="mt-2 h-3 w-16" />
                <div className="mt-4 flex gap-4 border-b border-border pb-2.5">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-20" />
                </div>
            </div>
            <div className="@3xl:px-12">
                <SkeletonGrid />
            </div>
        </div>
    )
}
