'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { toast } from 'sonner'
import { Badge, GlassStatus } from '@rerun/ui/primitives'
import { revokeAgentShareAction } from '@/app/api/_actions/agent-share.actions'
import type { SharedLinks } from '@/components/agent/share/useSharedLinks'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { CopyIcon, Trash2Icon } from '@/lib/icons'
import type { WorkspaceShare } from '@/lib/agents/share-read'
import { useCopy } from '@/lib/use-copy'
import { useTranslations } from 'next-intl'

import { useCoworkerNames } from './useCoworkerNames'

// A link has no expiry, so revoking is the only way it ever ends: it has to be reachable from the
// agent it came from, not only from the dialog that created it.
export function SharedLinksSection({ agentId, links }: { agentId: string; links: SharedLinks }) {
    const canManage = useCanOnAgent('coworkers.share', agentId)
    const manageReason = useAgentPermissionReason('coworkers.share', agentId)
    const t = useTranslations('agent.sharedLinksSection')
    const errorText = useErrorText()
    const { shareLinks } = useWorkspaceFeatures()
    const { data: shares, error, retry, update } = links

    async function revoke({ id, coworkers }: WorkspaceShare) {
        const result = await revokeAgentShareAction(id)
        if (!result.ok) {
            toast.error(t('revokeFailed'), { description: errorText(result) })
            return
        }
        update(current => current.filter(share => share.id !== id))
        toast.success(t('revoked'), { description: t('revokedDescription', { count: coworkers.length }) })
    }

    if (!shareLinks) return null
    if (error) return <ReadError error={error} onRetry={retry} />
    if (shares === undefined) return <Skeleton className="h-14 w-full" />
    if (shares.length === 0) return null

    return (
        <PanelSection label={t('label')} description={t('helper')}>
            <PanelList>
                {shares.map(share => (
                    <ShareRow key={share.id} share={share} agentId={agentId} revokeDisabledReason={canManage ? undefined : manageReason} onRevoke={() => revoke(share)} />
                ))}
            </PanelList>
        </PanelSection>
    )
}

function ShareRow({ share, agentId, revokeDisabledReason, onRevoke }: { share: WorkspaceShare; agentId: string; revokeDisabledReason?: string; onRevoke: () => void }) {
    const { copied, copy } = useCopy()
    const t = useTranslations('agent.sharedLinksSection')
    const namesOf = useCoworkerNames()
    const count = share.coworkers.length
    const others = share.coworkers.filter(coworker => coworker.agentId !== agentId).map(coworker => coworker.name)
    const carried = (['memories', 'database', 'files'] as const).filter(bucket => share.include[bucket]).map(bucket => t(`carried.${bucket}`))

    return (
        <PanelRow
            title={share.installCount === 0 ? t('notUsed') : t('added', { count: share.installCount })}
            description={others.length > 0 ? t('with', { names: namesOf(others) }) : carried.length === 0 ? t('agentOnly') : undefined}
            meta={carried.length > 0 ? carried.map(label => <Badge key={label} tone="orange">{label}</Badge>) : undefined}
            actions={
                <>
                    <Button size="icon-sm" variant="ghost" aria-label={t('copy')} onClick={() => copy(share.url)}>
                        {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3.5" />}
                    </Button>
                    <TooltipDisabledReason reason={revokeDisabledReason}>
                        <ConfirmDialog
                            title={t('revokeTitle')}
                            description={t('revokeDescription', { count })}
                            confirmLabel={t('revoke')}
                            onConfirm={onRevoke}
                        >
                            <Button size="icon-sm" variant="ghost" aria-label={t('revokeLabel')} disabled={!!revokeDisabledReason} className="text-destructive hover:text-destructive">
                                <Trash2Icon className="size-3.5" />
                            </Button>
                        </ConfirmDialog>
                    </TooltipDisabledReason>
                </>
            }
        />
    )
}
