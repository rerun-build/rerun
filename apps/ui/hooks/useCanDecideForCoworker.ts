'use client'

import { FOREMAN_AGENT_ID, permissionOpen, type PermissionKey } from '@rerun/contracts'

import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useRefusalText } from '@/hooks/useBoxManageReason'
import { boxAccessFor, permissionRefusal, viewerPermissions, type PermissionRefusal } from '@/lib/board/box-access'
import { useBoardStore } from '@/stores/board.store'
import { useOptionalSession } from '@/supabase/session/SessionProvider'

// Taking a skill or a routine a coworker proposes changes what it keeps: the gesture of editing it.
const DECISION: PermissionKey = 'coworkers.edit'

// Why this viewer may not decide what a coworker keeps, or null. The labs draw these cards with no
// session behind them, where `useCanOnAgent` would throw: there the decision stays open.
function useDecisionRefusal(agentId: string | undefined): PermissionRefusal {
    const session = useOptionalSession()
    const features = useWorkspaceFeatures()
    const space = useBoardStore(state => {
        const spaceId = state.agents.find(agent => agent.id === agentId)?.spaceId
        return spaceId ? state.spaces.find(candidate => candidate.id === spaceId) : undefined
    })
    const grants = useBoardStore(state => state.spaceGrants)
    if (!session) return null
    if (!session.role) return 'box'
    const viewer = { userId: session.user?.id ?? null, role: session.role, boxScope: session.boxScope, permissions: session.permissions }
    const permissions = viewerPermissions(viewer)
    // The Chief of Staff sits in no Box: whoever may configure it changes what it keeps.
    const access = agentId === FOREMAN_AGENT_ID ? (permissions.has('chiefOfStaff.configure') ? 'manage' : 'use') : boxAccessFor(viewer, space, grants)
    return permissionRefusal({ permissions, key: DECISION, access, open: permissionOpen(features, DECISION) })
}

export function useCanDecideForCoworker(agentId: string | undefined): boolean {
    return useDecisionRefusal(agentId) === null
}

export function useDecideForCoworkerReason(agentId: string | undefined): string {
    return useRefusalText(useDecisionRefusal(agentId), agentId)
}
