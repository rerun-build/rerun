'use client'

import { coworkerAccessSummary } from '@/components/agent/access-summary'
import type { AgentSettingsProps } from '@/components/agent/settings/types'
import { BoxAccessDialog } from '@/components/dialogs/BoxAccessDialog'
import { useAgentAccess, useCan } from '@/hooks/useBoxAccess'
import type { IsoAgent } from '@/lib/board/types'
import { useBoardStore } from '@/stores/board.store'
import { agentKindPolicy } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

// Access is read from the coworker and set on its Box: the row says who reaches it and opens the Box's own dialog.
export function useCoworkerAccess(agent: Pick<IsoAgent, 'id' | 'spaceId' | 'kind'>): { access: AgentSettingsProps['access']; dialog: ReactNode } {
    const t = useTranslations('agent')
    const tSummary = useTranslations('agent.accessSummary')
    const canChangeAccess = useCan('boxes.access')
    const access = useAgentAccess(agent.id)
    const space = useBoardStore(s => s.spaces.find(candidate => candidate.id === agent.spaceId))
    const grantCount = useBoardStore(s => s.spaceGrants.filter(grant => grant.space_id === agent.spaceId).length)
    const [open, setOpen] = useState(false)

    if (!space || agentKindPolicy(agent.kind ?? 'coworker').reach !== 'box') return { access: undefined, dialog: null }
    return {
        access: {
            summary: coworkerAccessSummary({ isAdmin: canChangeAccess, visibility: space.visibility, access, grantCount, boxName: space.name || t('untitledBox') }, tSummary),
            onManage: canChangeAccess ? () => setOpen(true) : undefined,
        },
        dialog: canChangeAccess && <BoxAccessDialog spaceId={space.id} boxName={space.name} open={open} onOpenChange={setOpen} />,
    }
}
