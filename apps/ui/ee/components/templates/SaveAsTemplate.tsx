'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { CaptureAgentsDialog } from '@/components/templates/capture/CaptureAgentsDialog'
import type { CaptureActions } from '@/components/templates/capture/types'
import { canSaveWorkspaceTemplateAction, listWorkspaceCaptureSourcesAction, planWorkspaceCaptureAction, saveWorkspaceTemplateAction } from '@/ee/actions/organization-templates.actions'
import { NewTemplateDialog, type NewTemplate } from '@/ee/components/organization/NewTemplateDialog'
import { useBoardStore } from '@/stores/board.store'
import { useSession } from '@/supabase/session/SessionProvider'

// « Save as template » shows to the team of the organization that runs the workspace, never to its client.
export function useCanSaveAsTemplate(): boolean {
    const { workspace } = useSession()
    const managedId = workspace?.organization_id ? workspace.id : null
    const [allowed, setAllowed] = useState<{ workspaceId: number; allowed: boolean } | null>(null)
    useEffect(() => {
        if (!managedId) return
        let cancelled = false
        void canSaveWorkspaceTemplateAction()
            .then(answer => !cancelled && setAllowed({ workspaceId: managedId, allowed: answer }))
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [managedId])
    return !!managedId && allowed?.workspaceId === managedId && allowed.allowed
}

function captureActions(agentId: string, template: NewTemplate): CaptureActions {
    return {
        listSources: () => listWorkspaceCaptureSourcesAction(agentId),
        plan: input => planWorkspaceCaptureAction(input),
        capture: ({ selections }) => saveWorkspaceTemplateAction({ name: template.name, description: template.description, selections }),
    }
}

// Named first, then the capture of that coworker: the template is kept to the team until the console
// offers it to clients.
export function SaveAsTemplateDialog({ agentId, onClose }: { agentId: string | null; onClose: () => void }) {
    const t = useTranslations('organization.templates')
    const { workspace } = useSession()
    const coworkerCount = useBoardStore(state => state.agents.filter(agent => (agent.kind ?? 'coworker') === 'coworker').length)
    const [named, setNamed] = useState<NewTemplate | null>(null)

    const close = () => {
        setNamed(null)
        onClose()
    }

    if (!agentId || !workspace) return null
    return (
        <>
            <NewTemplateDialog open={!named} onOpenChange={open => !open && close()} workspaces={[{ id: workspace.id, name: workspace.name ?? '', iconUrl: workspace.icon_url ?? null, coworkerCount }]} onContinue={setNamed} />
            {named && <CaptureAgentsDialog open onOpenChange={open => !open && close()} actions={captureActions(agentId, named)} onCaptured={() => toast.success(t('saved', { name: named.name }))} />}
        </>
    )
}
