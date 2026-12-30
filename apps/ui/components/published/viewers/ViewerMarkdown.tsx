'use client'

import dynamic from 'next/dynamic'
import { Skeleton } from '@/components/ui/skeleton'

const LINE_WIDTHS = ['w-full', 'w-11/12', 'w-full', 'w-4/5', 'w-2/3']

// Read in the visitor's browser, never on the server everyone shares.
export const ViewerMarkdown = dynamic(() => import('./ViewerDocument').then(module => module.ViewerDocument), { ssr: false, loading: DocumentSkeleton })

function DocumentSkeleton() {
    return (
        <div>
            <Skeleton className="mb-6 h-9 w-3/5 max-md:h-7" />
            <div className="space-y-3">
                {LINE_WIDTHS.map((width, index) => (
                    <Skeleton key={index} className={`h-4 ${width}`} />
                ))}
            </div>
        </div>
    )
}
