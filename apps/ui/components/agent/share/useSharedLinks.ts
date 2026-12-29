'use client'

import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useActionRead, type ActionRead } from '@/hooks/useActionRead'
import { RefusalError } from '@/hooks/useErrorText'
import type { WorkspaceShare } from '@/lib/agents/share-read'
import { readBootPart } from '@/lib/boot/read-boot-part'

export type SharedLinks = ActionRead<WorkspaceShare[]>

// The links made from a coworker, `null` for one that shares none. A workspace whose links are switched
// off refuses the read, so it is not asked.
export function useSharedLinks(agentId: string | null): SharedLinks {
    const { shareLinks } = useWorkspaceFeatures()
    return useActionRead(shareLinks ? agentId : null, async () => {
        const result = await readBootPart('agentShares')
        if (!result.ok) throw new RefusalError(result)
        // Filtered on the id rather than the name: two agents can share a name, and the name on
        // a link is the one frozen when it was made.
        return result.shares.filter(share => share.coworkers.some(coworker => coworker.agentId === agentId))
    })
}
