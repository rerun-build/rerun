'use client'

import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { createAgentShareAction, planAgentSharesAction } from '@/app/api/_actions/agent-share.actions'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useSpaceIdsWhereCan } from '@/hooks/useBoxAccess'
import { sidebarSections } from '@/lib/workspace-view'
import { useBoardStore } from '@/stores/board.store'

import { ShareTeamDialogBody } from './ShareTeamDialogBody'
import { useShareTeamFlow, type ShareTeamActions, type TeamBox } from './useShareTeamFlow'

const ACTIONS: ShareTeamActions = { plans: planAgentSharesAction, create: createAgentShareAction }

// The coworkers the caller may send, Box by Box, in the order of the Simple view's list.
export function useShareableBoxes(): TeamBox[] {
    const untitled = useTranslations('builder.contextMenu')('untitledBox')
    const shareable = useSpaceIdsWhereCan('coworkers.share')
    const spaces = useBoardStore(state => state.spaces)
    const agents = useBoardStore(state => state.agents)
    return useMemo(
        () =>
            sidebarSections(agents, spaces)
                .filter(({ box, members }) => shareable.has(box.id) && members.length > 0)
                .map(({ box, members }) => ({ id: box.id, name: box.name || untitled, members: members.map(({ id, name, description }) => ({ id, name, description: description ?? '' })) })),
        [spaces, agents, shareable, untitled],
    )
}

// Opened from a Box: everyone in it is picked.
export function ShareTeamDialog({ boxId, onClose }: { boxId: string | null; onClose: () => void }) {
    return (
        <Dialog open={!!boxId} onOpenChange={open => !open && onClose()}>
            <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">{boxId && <ShareTeamContent fromBoxId={boxId} onClose={onClose} />}</DialogContent>
        </Dialog>
    )
}

// What the dialog of one coworker turns into once others join it, that one already picked.
export function ShareTeamContent({ fromBoxId, agentId, onClose }: { fromBoxId: string; agentId?: string; onClose: () => void }) {
    const boxes = useShareableBoxes()
    const initialIds = agentId ? [agentId] : (boxes.find(box => box.id === fromBoxId)?.members.map(member => member.id) ?? [])
    const flow = useShareTeamFlow({ boxes, initialIds, actions: ACTIONS })
    return <ShareTeamDialogBody boxes={boxes} fromBoxId={fromBoxId} flow={flow} onClose={onClose} />
}
