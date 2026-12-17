'use client'

import type { PinnedModel } from '@rerun/contracts'
import { useCoworkerPortraits } from '@rerun/ui/inbox'
import { useMemo, useState } from 'react'

import { NewCoworkerDialog, type NewCoworker, type NewCoworkerBox } from '@/components/dialogs/new-agent/NewCoworkerDialog'
import { NewAgentModelPicker } from '@/components/dialogs/new-agent/NewAgentModelPicker'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useCanInSpace, useSpaceIdsWhereCan } from '@/hooks/useBoxAccess'
import { useConnectorCatalog } from '@/lib/new-agent/useConnectorCatalog'
import { useBoxAgentSuggestions } from '@/lib/onboarding/useBoxAgentSuggestions'
import { useStartScratchAgent } from '@/lib/templates/useStartScratchAgent'
import { useBoardStore } from '@/stores/board.store'

// The New coworker dialog, fed from the board: the Boxes the caller may create a coworker in, the suggestions of the
// Box it was opened from, and the model picker when the workspace offers it. The coworker is created
// in the Box picked, on a cell the server finds, and its chat opens.
//
// Opened from a Box, it carries that Box: the suggestions are the ones that belong there, and it is
// picked already when the caller may create a coworker there.
export function NewAgentDialog({ open, onOpenChange, onBrowseTemplates, spaceId = null }: { open: boolean; onOpenChange: (open: boolean) => void; onBrowseTemplates: (slug?: string) => void; spaceId?: string | null }) {
    const startScratchAgent = useStartScratchAgent()
    const { suggestions, heading } = useBoxAgentSuggestions(spaceId, open)
    const catalog = useConnectorCatalog(open)
    const boxes = useCreatableBoxes()
    const asked = useCanInSpace('coworkers.create', spaceId) ? spaceId : null
    const withLook = useCoworkerPortraits() === null
    const modelPicker = useWorkspaceFeature('modelPicker')
    // Reset with the dialog, however it closes: the next coworker starts again on the workspace default.
    const [model, setModel] = useState<PinnedModel | null>(null)

    const change = (next: boolean) => {
        if (!next) setModel(null)
        onOpenChange(next)
    }
    const create = (coworker: NewCoworker) => {
        startScratchAgent(coworker, model ?? undefined)
        change(false)
    }

    return (
        <NewCoworkerDialog
            open={open}
            onOpenChange={change}
            boxes={boxes}
            boxId={asked}
            suggestions={suggestions}
            suggestionsHeading={heading}
            catalog={catalog}
            modelSlot={modelPicker && <NewAgentModelPicker value={model} onChange={setModel} />}
            withLook={withLook}
            onCreate={create}
            onBrowseTemplates={() => {
                change(false)
                onBrowseTemplates()
            }}
        />
    )
}

function useCreatableBoxes(): NewCoworkerBox[] {
    const spaces = useBoardStore(s => s.spaces)
    const agents = useBoardStore(s => s.agents)
    const creatable = useSpaceIdsWhereCan('coworkers.create')
    return useMemo(() => spaces.filter(space => creatable.has(space.id)).map(space => ({ id: space.id, name: space.name, coworkerIds: agents.filter(agent => agent.spaceId === space.id).map(agent => agent.id) })), [spaces, creatable, agents])
}
