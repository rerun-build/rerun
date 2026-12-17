'use client'

import { permissionOpen, type PermissionKey } from '@rerun/contracts'

import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { viewerPermissions } from '@/lib/board/box-access'
import { useSession } from '@/supabase/session/SessionProvider'

// Whether the caller's role holds a permission the organization leaves open. False while the role is
// still loading, so a control starts disabled rather than flashing open.
// Whether the caller's role holds a permission, whatever the organization switched off: for what stays
// open to whoever ran it before (paying the organization, withdrawing an invitation already sent).
export function useRoleCan(key: PermissionKey): boolean {
    const { role, permissions } = useSession()
    return !!role && viewerPermissions({ role, permissions }).has(key)
}

export function useCan(key: PermissionKey): boolean {
    const { role, permissions } = useSession()
    const features = useWorkspaceFeatures()
    if (!role) return false
    return viewerPermissions({ role, permissions }).has(key) && permissionOpen(features, key)
}
