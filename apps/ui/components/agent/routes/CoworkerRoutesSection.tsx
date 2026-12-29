'use client'

import { CoworkerRoutes } from '@/components/agent/routes/CoworkerRoutes'
import { useCoworkerRoutes } from '@/components/agent/routes/useCoworkerRoutes'
import { Skeleton } from '@/components/ui/skeleton'
import type { EngineAgentDetail } from '@/lib/engine/types'

type CoworkerRoutesSectionProps = {
    agentId: string
    detail: EngineAgentDetail
    // Whether its machine keeps routes per coworker, undefined until it says.
    supported: boolean | undefined
    manageReason?: string
}

export function CoworkerRoutesSection(props: CoworkerRoutesSectionProps) {
    const { routes, dialog } = useCoworkerRoutes(props)
    if (!routes) return null
    if (routes === 'loading') {
        return (
            <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-9 w-full" />
            </div>
        )
    }
    return (
        <>
            <CoworkerRoutes {...routes} />
            {dialog}
        </>
    )
}
