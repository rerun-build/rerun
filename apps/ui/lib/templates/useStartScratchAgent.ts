'use client'

import type { NewCoworker } from '@/components/dialogs/new-agent/NewCoworkerDialog'
import { useBoxViewer } from '@/hooks/useBoxAccess'
import { useBoardStore } from '@/stores/board.store'
import { track } from '@rerun/analytics/client'
import type { PinnedModel } from '@rerun/contracts'

// The coworker of the New coworker dialog, created at once in the Box it picked, on a cell the server
// finds, with its look, its apps and the model picked beside Next; then its chat opens. Its job, when
// it came from a suggestion, is sent verbatim as the opening message.
//
// Without a Box to offer (a workspace that has none yet), it goes the way of any creation: the board
// draws the first Box, a list makes one on the server.
export function useStartScratchAgent() {
    const requestCreation = useBoardStore(s => s.requestCreation)
    const placeInBox = useBoardStore(s => s.placeInBox)
    const viewer = useBoxViewer()
    const isFirstAgent = useBoardStore(s => s.spaces.length === 0)

    return ({ name, look, spaceId, serviceSlugs, job, suggestionId }: NewCoworker, model?: PinnedModel) => {
        const request = { kind: 'scratch' as const, draft: { name: name.trim(), look, serviceSlugs, kickoff: job, ...(model ? { model } : {}) } }
        if (spaceId) void placeInBox(request, spaceId, viewer)
        else requestCreation({ ...request, spaceId: null }, viewer)
        if (isFirstAgent) track('first_agent_created', { template: suggestionId ? `suggestion:${suggestionId}` : 'scratch' })
    }
}
