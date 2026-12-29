'use client'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { WorkspaceShare } from '@/lib/agents/share-read'
import { CopyIcon, Trash2Icon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'
import { Badge, GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { useCoworkerNames } from './useCoworkerNames'

export type SharedLinksListProps = { agentId: string; shares: WorkspaceShare[]; revokeDisabledReason?: string; onRevoke: (share: WorkspaceShare) => void }

export function SharedLinksList({ agentId, shares, revokeDisabledReason, onRevoke }: SharedLinksListProps) {
    return (
        <PanelList>
            {shares.map(share => (
                <ShareRow key={share.id} share={share} agentId={agentId} revokeDisabledReason={revokeDisabledReason} onRevoke={() => onRevoke(share)} />
            ))}
        </PanelList>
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
