import type { CaptureActions } from '@/components/templates/capture/types'
import { createOrganizationTemplateAction, listOrganizationCaptureSourcesAction, planOrganizationCaptureAction, recaptureOrganizationTemplateAction } from '@/ee/actions/organization-templates.actions'

import type { NewTemplate } from '../NewTemplateDialog'

// A capture under way: into a new template once named, or into one that exists again.
export type Capturing = { kind: 'new'; template: NewTemplate } | { kind: 'again'; templateId: string; name: string; workspaceId: number; chiefOfStaffInstall: string | null }

export function captureActions(capturing: Capturing, onCaptured: (coworkers: number) => void): CaptureActions {
    const workspaceId = capturing.kind === 'new' ? capturing.template.workspaceId : capturing.workspaceId
    return {
        listSources: () => listOrganizationCaptureSourcesAction(workspaceId),
        plan: ({ spaceId, agentIds }) => planOrganizationCaptureAction({ workspaceId, spaceId, agentIds }),
        capture: async ({ selections, chiefOfStaffInstall }) => {
            const result = await (capturing.kind === 'new' ? createOrganizationTemplateAction({ ...capturing.template, selections, chiefOfStaffInstall }) : recaptureOrganizationTemplateAction(capturing.templateId, { selections, chiefOfStaffInstall }))
            if (result.ok) onCaptured(result.captured)
            return result
        },
        chiefOfStaff: { install: capturing.kind === 'again' ? capturing.chiefOfStaffInstall : null },
    }
}
