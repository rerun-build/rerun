import 'server-only'

import type { ConsoleTemplate } from '@/ee/components/organization/types'

import { readOrganizationWorkspaces, type OrganizationContext } from './organization-context.service'
import { readTemplateInstalls } from './organization-template-installs.service'
import { listOrganizationTemplates, toConsoleTemplate } from './organization-templates.service'

export type OrganizationTemplates = { templates: ConsoleTemplate[] }

// What the console's Templates page reads beside the workspaces, which the whole console shares.
export async function loadConsoleTemplates(ctx: OrganizationContext): Promise<OrganizationTemplates> {
    const [templates, workspaces, installs] = await Promise.all([listOrganizationTemplates(ctx), readOrganizationWorkspaces(ctx), readTemplateInstalls(ctx)])
    return { templates: templates.map(template => toConsoleTemplate(template, workspaces, installs.get(template.id))) }
}
