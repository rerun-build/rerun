import { z } from 'zod'

import { operation, organizationTemplateSchema, organizationWorkspaceIdSchema, templatePath } from './organization-api-schemas.js'
import { templateKeepOffSchema } from './template-library.js'

// What the organization API does with templates beyond one workspace: Rerun's library, and one template in
// several workspaces at once. Assembled into `organizationApi`.

export const INSTALL_WORKSPACES_MAX = 500

const libraryTemplateSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    category: z.string(),
    coworkers: z.array(z.object({ name: z.string(), role: z.string() })),
    templateId: z.string().nullable().describe('Your copy of it, null while you have none.'),
})

const templateInstallSchema = z.object({
    workspaceId: z.number().int(),
    status: z.enum(['installed', 'waiting', 'failed']),
    problem: z
        .enum(['archived', 'suspended', 'restoring', 'machine', 'outdated', 'empty', 'stopped', 'partial', 'failed'])
        .nullable()
        .describe('Why it failed: the workspace is archived, suspended or being restored, its machine does not answer or is too old to keep routines or webhooks off, the template holds no coworker, the install stopped, some of its coworkers did not go in (`partial`: delete the ones that did, then install it again), or anything else.'),
})

const installsSchema = z.object({ data: z.array(templateInstallSchema) })

export const templateOperations = {
    listLibraryTemplates: operation({
        method: 'GET',
        path: '/library-templates',
        access: 'read',
        description: 'List the templates of the public library you may copy into your organization.',
        response: z.object({ data: z.array(libraryTemplateSchema) }),
    }),
    copyLibraryTemplate: operation({
        method: 'POST',
        path: '/library-templates/{libraryTemplateId}/copy',
        access: 'write',
        description: 'Copy a template of the public library into your organization, under your brand and internal. The copy is yours: a later change to the original never reaches it. Once per template.',
        params: { libraryTemplateId: z.guid() },
        response: organizationTemplateSchema,
        status: 201,
    }),
    installTemplateInWorkspaces: operation({
        method: 'POST',
        path: '/templates/{templateId}/installs',
        access: 'write',
        description: 'Install one template of your organization in several workspaces, in the background. A workspace that already has it is left as it is, and sending the same request again starts nothing twice. Answers where each workspace stands: follow it with list_template_installs.',
        params: templatePath,
        body: z.object({ workspaceIds: z.array(organizationWorkspaceIdSchema).min(1).max(INSTALL_WORKSPACES_MAX) }).extend(templateKeepOffSchema.shape),
        response: installsSchema,
    }),
    listTemplateInstalls: operation({
        method: 'GET',
        path: '/templates/{templateId}/installs',
        access: 'read',
        description: 'Read which workspaces have a template, which are about to, and which it could not reach.',
        params: templatePath,
        response: installsSchema,
    }),
}
