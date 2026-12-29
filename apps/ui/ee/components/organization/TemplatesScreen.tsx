'use client'

import { useState } from 'react'

import { CaptureAgentsDialog } from '@/components/templates/capture/CaptureAgentsDialog'
import type { CaptureActions } from '@/components/templates/capture/types'
import { createOrganizationTemplateAction, deleteOrganizationTemplateAction, listOrganizationCaptureSourcesAction, listOrganizationTemplatesAction, planOrganizationCaptureAction, recaptureOrganizationTemplateAction, setOrganizationTemplateReachAction } from '@/ee/actions/organization-templates.actions'
import type { OrganizationTemplates } from '@/ee/services/organization-templates.service'

import { useWriteBlock } from './ConsoleProvider'
import { NewTemplateDialog, type NewTemplate } from './NewTemplateDialog'
import { TemplatesView } from './TemplatesView'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

// A capture under way: into a new template once named, or into one that exists again.
type Capturing = { kind: 'new'; template: NewTemplate } | { kind: 'again'; templateId: string; workspaceId: number; chiefOfStaffInstall: string | null }

function captureActions(capturing: Capturing): CaptureActions {
    const workspaceId = capturing.kind === 'new' ? capturing.template.workspaceId : capturing.workspaceId
    return {
        listSources: () => listOrganizationCaptureSourcesAction(workspaceId),
        plan: ({ spaceId, agentIds }) => planOrganizationCaptureAction({ workspaceId, spaceId, agentIds }),
        capture: ({ selections, chiefOfStaffInstall }) => (capturing.kind === 'new' ? createOrganizationTemplateAction({ ...capturing.template, selections, chiefOfStaffInstall }) : recaptureOrganizationTemplateAction(capturing.templateId, { selections, chiefOfStaffInstall })),
        chiefOfStaff: { install: capturing.kind === 'again' ? capturing.chiefOfStaffInstall : null },
    }
}

export function TemplatesScreen({ initial }: { initial: OrganizationTemplates }) {
    const block = useWriteBlock()
    const { data, expect, reload } = useConsoleData<OrganizationTemplates>(initial, listOrganizationTemplatesAction)
    const { change } = useConsoleChange(reload)
    const [naming, setNaming] = useState(false)
    const [capturing, setCapturing] = useState<Capturing | null>(null)

    return (
        <>
            <TemplatesView
                templates={data.templates}
                workspaces={data.workspaces}
                block={block}
                onNew={() => setNaming(true)}
                onReachChange={(template, reach) => {
                    const undo = expect(current => ({ ...current, templates: current.templates.map(other => (other.id === template.id ? { ...other, reach } : other)) }))
                    void change(() => setOrganizationTemplateReachAction(template.id, reach), undo)
                }}
                onRecapture={template => template.source && setCapturing({ kind: 'again', templateId: template.id, workspaceId: template.source.id, chiefOfStaffInstall: template.chiefOfStaffInstall })}
                onDelete={template => {
                    const undo = expect(current => ({ ...current, templates: current.templates.filter(other => other.id !== template.id) }))
                    void change(() => deleteOrganizationTemplateAction(template.id), undo)
                }}
            />
            <NewTemplateDialog
                open={naming}
                onOpenChange={setNaming}
                workspaces={data.workspaces.filter(workspace => workspace.coworkerCount > 0)}
                onContinue={template => {
                    setNaming(false)
                    setCapturing({ kind: 'new', template })
                }}
            />
            {capturing && <CaptureAgentsDialog open onOpenChange={open => !open && setCapturing(null)} actions={captureActions(capturing)} onCaptured={() => void reload()} />}
        </>
    )
}
