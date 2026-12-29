'use client'

import { SharedLinksList } from '@/components/agent/share/SharedLinksList'
import { useRevocableLinks, type SharedLinks } from '@/components/agent/share/useSharedLinks'
import { PanelSection } from '@/components/ui/panel-list'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useTranslations } from 'next-intl'

export function SharedLinksSection({ agentId, links: read }: { agentId: string; links: SharedLinks }) {
    const t = useTranslations('agent.sharedLinksSection')
    const { shareLinks } = useWorkspaceFeatures()
    const links = useRevocableLinks(agentId, read)

    if (!shareLinks) return null
    if (read.error) return <ReadError error={read.error} onRetry={read.retry} />
    if (!links) return <Skeleton className="h-14 w-full" />
    if (links.shares.length === 0) return null

    return (
        <PanelSection label={t('label')} description={t('helper')}>
            <SharedLinksList {...links} />
        </PanelSection>
    )
}
