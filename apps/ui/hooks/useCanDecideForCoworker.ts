'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { boxAccessFor } from '@/lib/board/box-access'
import { useBoardStore } from '@/stores/board.store'
import { useOptionalSession } from '@/supabase/session/SessionProvider'

// Whether this viewer may decide what a coworker keeps (a skill, a routine): `manage` on its Box, or a
// workspace admin for the Chief of Staff. The labs draw these cards with no session behind them, where
// `useCanManageAgent` would throw: there the decision stays open, as it was before access by Box.
export function useCanDecideForCoworker(agentId: string | undefined): boolean {
    const session = useOptionalSession()
    const space = useBoardStore(state => {
        const spaceId = state.agents.find(agent => agent.id === agentId)?.spaceId
        return spaceId ? state.spaces.find(candidate => candidate.id === spaceId) : undefined
    })
    const grants = useBoardStore(state => state.spaceGrants)
    if (!session) return true
    // The Chief of Staff sits in no Box: what it keeps is a workspace admin's to change.
    if (agentId === FOREMAN_AGENT_ID) return session.role === 'admin'
    return boxAccessFor({ userId: session.user?.id ?? null, role: session.role, boxScope: session.boxScope, permissions: session.permissions }, space, grants) === 'manage'
}
