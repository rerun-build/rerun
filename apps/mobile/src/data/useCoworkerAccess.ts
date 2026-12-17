import { FOREMAN_AGENT_ID, type AgentView, type Approver, type PermissionKey } from '@rerun/contracts'
import { useEffect, useMemo, useState } from 'react'

import { fetchAgentView } from '@/api/chat'
import { coworkerManageLock, knownCoworkerAccess, UNKNOWN_ACCESS, type CoworkerAccess, type ManageLock } from '@/auth/access'
import { useAuth, useWorkspacePermissions } from '@/auth/AuthProvider'
import { cachedBoard, loadCoworkerDetail, readCoworkerDetails, readCoworkerScreen } from '@/data/local-cache'

// The coworker as the hub answers it now, null until it has: every screen that reads it asks once
// per opening, through the copy the phone keeps.
function useFetchedCoworkerView(agentId: string, wanted = true): AgentView | null {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const foreman = agentId === FOREMAN_AGENT_ID
    const askedFor = `${workspaceId}:${agentId}`
    const [fetched, setFetched] = useState<{ askedFor: string; view: AgentView } | null>(null)

    useEffect(() => {
        if (!accessToken || !workspaceId || foreman || !wanted) return
        let cancelled = false
        loadCoworkerDetail(workspaceId, agentId, 'view', () => fetchAgentView({ accessToken, workspaceId }, agentId))
            .then(view => {
                if (!cancelled) setFetched({ askedFor: `${workspaceId}:${agentId}`, view })
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [accessToken, workspaceId, agentId, foreman, wanted])

    return fetched?.askedFor === askedFor ? fetched.view : null
}

// The caller's level on a coworker, for a screen opened with only its id (the chat's model sheet, a
// card opening its apps). The copy the phone kept answers first, the hub is always asked and its
// answer wins: a Box handed over or taken back since the last visit shows on the next open.
export function useCoworkerAccess(agentId: string): CoworkerAccess {
    const { me } = useAuth()
    const workspaceId = me?.workspace.id
    const kept = useMemo(
        () => (workspaceId ? knownCoworkerAccess(agentId, { agents: cachedBoard(workspaceId).read()?.agents, views: [readCoworkerScreen(workspaceId, agentId).view, readCoworkerDetails(workspaceId, agentId).view] }) : UNKNOWN_ACCESS),
        [workspaceId, agentId]
    )
    const fetched = useFetchedCoworkerView(agentId)
    return fetched ? { access: fetched.agent.access, known: true } : kept
}

// The member who answers the coworker's approvals, as the hub last said: null for nobody (or the
// Chief of Staff, whose cards are never addressed), undefined while nothing is known yet. The hub is
// only asked while `wanted`: a card addressed to someone else is on screen.
export function useCoworkerApprover(agentId: string, wanted: boolean): Approver | null | undefined {
    const { me } = useAuth()
    const workspaceId = me?.workspace.id
    const fetched = useFetchedCoworkerView(agentId, wanted)
    const kept = useMemo(() => (workspaceId && wanted ? (readCoworkerDetails(workspaceId, agentId).view ?? readCoworkerScreen(workspaceId, agentId).view ?? null) : null), [workspaceId, agentId, wanted])
    if (agentId === FOREMAN_AGENT_ID) return null
    const view = fetched ?? kept
    return view ? (view.detail?.config.approver ?? null) : undefined
}

// The lock on what changes a coworker itself (its routines, its apps, its look): a role that holds the
// permission of the gesture and manages its Box, or for the Chief of Staff a role that configures it.
export function useCoworkerManageLock(agentId: string, key?: PermissionKey): ManageLock {
    return coworkerManageLock(agentId, useCoworkerAccess(agentId), useWorkspacePermissions(), key)
}
