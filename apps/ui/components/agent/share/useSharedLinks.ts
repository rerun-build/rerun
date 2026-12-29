'use client'

import { revokeAgentShareAction } from '@/app/api/_actions/agent-share.actions'
import type { SharedLinksListProps } from '@/components/agent/share/SharedLinksList'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useActionRead, type ActionRead } from '@/hooks/useActionRead'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import type { WorkspaceShare } from '@/lib/agents/share-read'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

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

// A link has no expiry, so revoking is the only way it ever ends: it has to be reachable from the
// agent it came from, not only from the dialog that created it.
export function useRevocableLinks(agentId: string, { data: shares, update }: SharedLinks): SharedLinksListProps | undefined {
    const canManage = useCanOnAgent('coworkers.share', agentId)
    const manageReason = useAgentPermissionReason('coworkers.share', agentId)
    const t = useTranslations('agent.sharedLinksSection')
    const errorText = useErrorText()

    async function revoke({ id, coworkers }: WorkspaceShare) {
        const result = await revokeAgentShareAction(id)
        if (!result.ok) {
            toast.error(t('revokeFailed'), { description: errorText(result) })
            return
        }
        update(current => current.filter(share => share.id !== id))
        toast.success(t('revoked'), { description: t('revokedDescription', { count: coworkers.length }) })
    }

    return shares && { agentId, shares, revokeDisabledReason: canManage ? undefined : manageReason, onRevoke: revoke }
}
