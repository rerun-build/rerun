'use client'

import { FULL_ACCESS, organizationStaffFeatures, WORKSPACE_ACCESS_PRESETS, type WorkspaceFeatures } from '@rerun/contracts'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { loadWorkspaceFeaturesAction } from '@/app/api/_actions/workspace-features.actions'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { useSession } from '@/supabase/session/SessionProvider'

import { ModelsOnOrganizationKeyContext, WorkspaceFeaturesContext } from './workspace-features'

export type InitialWorkspaceFeatures = { workspaceId: number; features: WorkspaceFeatures; modelsOnOrganizationKey: boolean } | null

// What the organization that runs the workspace set for it: what it leaves its client, and whether its
// own key pays for the models. The server refuses a closed feature anyway: this only keeps it out of
// sight. `initial` is what the page was rendered with, until the tab moves to another workspace; while
// that one is read, nothing that may be closed shows. The organization's own team keeps every feature but
// a Chief of Staff the workspace was not given.
export function WorkspaceFeaturesProvider({ initial, children }: { initial: InitialWorkspaceFeatures; children: ReactNode }) {
    const { workspace, organizationStaff } = useSession()
    const [loaded, setLoaded] = useState<InitialWorkspaceFeatures>(null)
    const workspaceId = workspace?.id ?? null
    const managed = isManagedWorkspace(workspace)
    const known = [initial, loaded].find(candidate => candidate !== null && candidate.workspaceId === workspaceId)

    useEffect(() => {
        if (!managed || known || workspaceId === null) return
        let cancelled = false
        void loadWorkspaceFeaturesAction()
            .then(settings => {
                if (!cancelled) setLoaded({ workspaceId, ...settings })
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [managed, known, workspaceId])

    const staffChiefOfStaff = !!known?.features.chiefOfStaff
    const features = useMemo(() => (!managed ? FULL_ACCESS : organizationStaff ? organizationStaffFeatures({ chiefOfStaff: staffChiefOfStaff }) : (known?.features ?? WORKSPACE_ACCESS_PRESETS.useOnly)), [managed, organizationStaff, staffChiefOfStaff, known?.features])
    return (
        <WorkspaceFeaturesContext.Provider value={features}>
            <ModelsOnOrganizationKeyContext.Provider value={managed && !!known?.modelsOnOrganizationKey}>{children}</ModelsOnOrganizationKeyContext.Provider>
        </WorkspaceFeaturesContext.Provider>
    )
}
