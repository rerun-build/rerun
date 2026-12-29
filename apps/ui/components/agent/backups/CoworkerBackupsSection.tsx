'use client'

import { CoworkerBackups } from '@/components/agent/backups/CoworkerBackups'
import { useCoworkerBackups } from '@/components/agent/backups/useCoworkerBackups'
import { Skeleton } from '@/components/ui/skeleton'
import type { EngineAgentDetail } from '@/lib/engine/types'

type CoworkerBackupsSectionProps = {
    agentId: string
    detail: EngineAgentDetail
    // Whether its machine keeps a chain per coworker, undefined until it says.
    supported: boolean | undefined
    manageReason?: string
}

export function CoworkerBackupsSection(props: CoworkerBackupsSectionProps) {
    const backups = useCoworkerBackups(props)
    if (!backups) return null
    if (backups === 'loading') {
        return (
            <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
            </div>
        )
    }
    return <CoworkerBackups {...backups} />
}
