'use client'

import { FOREMAN_AGENT_ID, permissionOpen, type PermissionKey } from '@rerun/contracts'

import { useWorkspaceFeature, useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { boxAccessFor, permissionRefusal, viewerPermissions, type BoxAccess, type BoxViewer, type PermissionRefusal } from '@/lib/board/box-access'
import { useBoardStore } from '@/stores/board.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useMemo } from 'react'

export function useBoxViewer(): BoxViewer {
    const { user, role, boxScope, permissions } = useSession()
    const userId = user?.id ?? null
    return useMemo(() => ({ userId, role, boxScope, permissions }), [userId, role, boxScope, permissions])
}

// Whether the caller's role holds a permission the organization leaves open. False while the role is
// still loading, so a control starts disabled rather than flashing open.
export function useCan(key: PermissionKey): boolean {
    const { role, permissions } = useSession()
    const features = useWorkspaceFeatures()
    if (!role) return false
    return viewerPermissions({ role, permissions }).has(key) && permissionOpen(features, key)
}

// The caller's level on a Box, from the board's own rows. `none` while the session is still loading,
// so a manage-only control starts disabled rather than flashing open.
export function useSpaceAccess(spaceId: string | null | undefined): BoxAccess {
    const viewer = useBoxViewer()
    const space = useBoardStore(state => (spaceId ? state.spaces.find(s => s.id === spaceId) : undefined))
    const grants = useBoardStore(state => state.spaceGrants)
    return boxAccessFor(viewer, space, grants)
}

// A coworker carries no access of its own: it is its Box's. The Chief of Staff sits in no Box: every
// member reaches it, and whoever may configure it changes what it keeps.
export function useAgentAccess(agentId: string | null | undefined): BoxAccess {
    const viewer = useBoxViewer()
    const spaceId = useBoardStore(state => (agentId ? state.agents.find(a => a.id === agentId)?.spaceId : undefined))
    const boxAccess = useSpaceAccess(spaceId)
    if (agentId !== FOREMAN_AGENT_ID) return boxAccess
    if (!viewer.role) return 'none'
    return viewerPermissions(viewer).has('chiefOfStaff.configure') ? 'manage' : 'use'
}

function useRefusal(key: PermissionKey, access: BoxAccess): PermissionRefusal {
    const viewer = useBoxViewer()
    const features = useWorkspaceFeatures()
    if (!viewer.role) return 'box'
    return permissionRefusal({ permissions: viewerPermissions(viewer), key, access, open: permissionOpen(features, key) })
}

// A permission of a Box, in one Box: why it is closed there, or null when the role holds it and the
// caller reaches the Box at its level.
export function useRefusalInSpace(key: PermissionKey, spaceId: string | null | undefined): PermissionRefusal {
    return useRefusal(key, useSpaceAccess(spaceId))
}

export function useRefusalOnAgent(key: PermissionKey, agentId: string | null | undefined): PermissionRefusal {
    return useRefusal(key, useAgentAccess(agentId))
}

export function useCanInSpace(key: PermissionKey, spaceId: string | null | undefined): boolean {
    return useRefusalInSpace(key, spaceId) === null
}

export function useCanOnAgent(key: PermissionKey, agentId: string | null | undefined): boolean {
    return useRefusalOnAgent(key, agentId) === null
}

export function useCanManageAgent(agentId: string | null | undefined): boolean {
    return useAgentAccess(agentId) === 'manage'
}

// The model a coworker runs is managed through its Box. An agent off the board (the Chief of Staff)
// has its model picked by every member, which the server enforces too (resolveRunTarget).
export function useCanPickAgentModel(agentId: string): boolean {
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const onBoard = useBoardStore(state => state.agents.some(agent => agent.id === agentId))
    const modelPicker = useWorkspaceFeature('modelPicker')
    return modelPicker && (canManage || !onBoard)
}

export function useCanManageSpace(spaceId: string | null | undefined): boolean {
    return useSpaceAccess(spaceId) === 'manage'
}

// The Boxes a coworker may be created in or moved to.
export function useManageableSpaceIds(): Set<string> {
    const viewer = useBoxViewer()
    const spaces = useBoardStore(state => state.spaces)
    const grants = useBoardStore(state => state.spaceGrants)
    return useMemo(() => new Set(spaces.filter(space => boxAccessFor(viewer, space, grants) === 'manage').map(space => space.id)), [viewer, spaces, grants])
}

// The Boxes where the caller's role holds a permission of a Box, at the level it asks: where a coworker
// may be created in or moved to with `coworkers.create`.
export function useSpaceIdsWhereCan(key: PermissionKey): Set<string> {
    const viewer = useBoxViewer()
    const open = useCan(key)
    const spaces = useBoardStore(state => state.spaces)
    const grants = useBoardStore(state => state.spaceGrants)
    return useMemo(() => {
        if (!open) return new Set<string>()
        const permissions = viewerPermissions(viewer)
        return new Set(spaces.filter(space => permissionRefusal({ permissions, key, access: boxAccessFor(viewer, space, grants) }) === null).map(space => space.id))
    }, [open, viewer, spaces, grants, key])
}
