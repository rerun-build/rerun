'use client'

import { FULL_ACCESS, WORKSPACE_ACCESS_PRESETS, type WorkspaceFeatures } from '@rerun/contracts'
import { useEffect, useState, type ReactNode } from 'react'

import { loadWorkspaceFeaturesAction } from '@/app/api/_actions/workspace-features.actions'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { useSession } from '@/supabase/session/SessionProvider'

import { WorkspaceFeaturesContext } from './workspace-features'

export type InitialWorkspaceFeatures = { workspaceId: number; features: WorkspaceFeatures } | null

// What the organization that runs the workspace leaves its client. The server refuses a closed feature
// anyway: this only keeps it out of sight. `initial` is what the page was rendered with, until the tab
// moves to another workspace; while that one is read, nothing that may be closed shows.
export function WorkspaceFeaturesProvider({ initial, children }: { initial: InitialWorkspaceFeatures; children: ReactNode }) {
    const { workspace, organizationStaff } = useSession()
    const [loaded, setLoaded] = useState<InitialWorkspaceFeatures>(null)
    const workspaceId = workspace?.id ?? null
    const open = !isManagedWorkspace(workspace) || !!organizationStaff
    const known = [initial, loaded].find(candidate => candidate !== null && candidate.workspaceId === workspaceId)?.features

    useEffect(() => {
        if (open || known || workspaceId === null) return
        let cancelled = false
        void loadWorkspaceFeaturesAction()
            .then(features => {
                if (!cancelled) setLoaded({ workspaceId, features })
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [open, known, workspaceId])

    const features = open ? FULL_ACCESS : (known ?? WORKSPACE_ACCESS_PRESETS.useOnly)
    return <WorkspaceFeaturesContext.Provider value={features}>{children}</WorkspaceFeaturesContext.Provider>
}
