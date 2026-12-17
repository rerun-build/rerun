'use client'

import { coworkerAccessSummary } from '@/components/agent/access-summary'
import { useBoxAccessCopy } from '@/components/dialogs/access-person'
import { BoxAccessDialog } from '@/components/dialogs/BoxAccessDialog'
import { Button } from '@/components/ui/button'
import { PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useAgentAccess, useCan } from '@/hooks/useBoxAccess'
import type { IsoAgent } from '@/lib/board/types'
import { useBoardStore } from '@/stores/board.store'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

// Access is read from the coworker and set on its Box: the row only says who reaches it.
export function AgentAccessRow({ agent }: { agent: Pick<IsoAgent, 'id' | 'spaceId'> }) {
    const t = useTranslations('agent')
    const tSummary = useTranslations('agent.accessSummary')
    const { adminOnly } = useBoxAccessCopy()
    const canChangeAccess = useCan('boxes.access')
    const access = useAgentAccess(agent.id)
    const space = useBoardStore(s => s.spaces.find(candidate => candidate.id === agent.spaceId))
    const grantCount = useBoardStore(s => s.spaceGrants.filter(grant => grant.space_id === agent.spaceId).length)
    const [dialogOpen, setDialogOpen] = useState(false)

    if (!space) return null

    const { title, detail } = coworkerAccessSummary({ isAdmin: canChangeAccess, visibility: space.visibility, access, grantCount, boxName: space.name || t('untitledBox') }, tSummary)

    return (
        <PanelSection label={t('agentAccessRow.label')}>
            <PanelRow
                title={title}
                description={detail}
                actions={
                    <TooltipDisabledReason reason={canChangeAccess ? undefined : adminOnly}>
                        <Button type="button" size="sm" variant="outline" disabled={!canChangeAccess} onClick={() => setDialogOpen(true)}>
                            {t('agentAccessRow.manage')}
                        </Button>
                    </TooltipDisabledReason>
                }
            />
            {canChangeAccess && <BoxAccessDialog spaceId={space.id} boxName={space.name} open={dialogOpen} onOpenChange={setDialogOpen} />}
        </PanelSection>
    )
}
