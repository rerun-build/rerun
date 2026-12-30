'use client'

import dynamic from 'next/dynamic'
import { Skeleton } from '@/components/ui/skeleton'

const ROW_COUNT = 8

// Drawn in the visitor's browser, never on the server everyone shares.
export const ViewerTable = dynamic(() => import('./TableGrid').then(module => module.TableGrid), { ssr: false, loading: TableSkeleton })

function TableSkeleton() {
    return (
        <div>
            {Array.from({ length: ROW_COUNT }, (_, row) => (
                <div key={row} className={row === 0 ? 'flex h-9 items-center gap-6 border-b bg-muted px-3' : 'flex h-9 items-center gap-6 border-b px-3'}>
                    <Skeleton className="h-3 w-4 shrink-0" />
                    <Skeleton className="h-4 w-1/4" />
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="ms-auto h-4 w-1/6" />
                </div>
            ))}
        </div>
    )
}
