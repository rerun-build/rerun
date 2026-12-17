import { z } from 'zod'

import { confirmation, operation, organizationWorkspaceIdSchema, workspacePath } from './organization-api-schemas.js'
import { PERMISSION_KEYS, ROLE_NAME_MAX, WORKSPACE_ROLE_KINDS, type PermissionKey } from './permissions.js'

// The roles of the organization API: the ones the organization writes and pushes into its workspaces,
// and the roles a workspace holds, which its members are given by `roleId`. Assembled into
// `organizationApi`.

export const permissionKeySchema = z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]])

export const organizationRoleReachSchema = z
    .discriminatedUnion('kind', [z.object({ kind: z.literal('all') }), z.object({ kind: z.literal('chosen'), workspaceIds: z.array(organizationWorkspaceIdSchema).max(500) })])
    .describe('`all`: every workspace of the organization holds it, the ones created later too; `chosen`: only `workspaceIds`.')
export type OrganizationRoleReach = z.infer<typeof organizationRoleReachSchema>

export const organizationRoleTemplateSchema = z.object({
    id: z.string(),
    name: z.string(),
    permissions: z.array(permissionKeySchema),
    reach: organizationRoleReachSchema,
    // Members and pending invitations holding it, across the workspaces it reaches.
    memberCount: z.number().int(),
    createdAt: z.string(),
})
export type OrganizationRoleTemplate = z.infer<typeof organizationRoleTemplateSchema>

const roleNameSchema = z.string().trim().min(1).max(ROLE_NAME_MAX)

export const organizationRoleTemplateInputSchema = z.object({
    name: roleNameSchema,
    permissions: z.array(permissionKeySchema).max(PERMISSION_KEYS.length),
    reach: organizationRoleReachSchema,
})
export type OrganizationRoleTemplateInput = z.infer<typeof organizationRoleTemplateInputSchema>

export const workspaceRoleViewSchema = z.object({
    id: z.string(),
    kind: z.enum(WORKSPACE_ROLE_KINDS).describe('`admin` holds every permission; `default` and `custom` are the workspace\'s own; `organization` is one of yours, pushed there.'),
    name: z.string().describe('In English for the roles Rerun names, as written for the others.'),
    permissions: z.array(permissionKeySchema),
    organizationRoleId: z.string().nullable().describe('The role of your organization it was pushed from.'),
})

const rolePath = { roleId: z.guid() }

export const roleOperations = {
    listRoles: operation({
        method: 'GET',
        path: '/roles',
        access: 'read',
        description: 'List the roles of your organization: their permissions, the workspaces they reach and how many people hold them.',
        response: z.object({ data: z.array(organizationRoleTemplateSchema) }),
    }),
    createRole: operation({
        method: 'POST',
        path: '/roles',
        access: 'write',
        description: 'Write a role of your organization. It is pushed at once into every workspace it reaches, where its admins can give it but not change it.',
        body: organizationRoleTemplateInputSchema,
        response: organizationRoleTemplateSchema,
        status: 201,
    }),
    updateRole: operation({
        method: 'PUT',
        path: '/roles/{roleId}',
        access: 'write',
        description: 'Replace the name, the permissions and the reach of a role. Every workspace it reaches holds the new version at once; one it no longer reaches loses it, and its people holding it become members.',
        params: rolePath,
        body: organizationRoleTemplateInputSchema,
        response: organizationRoleTemplateSchema,
    }),
    deleteRole: operation({
        method: 'DELETE',
        path: '/roles/{roleId}',
        access: 'write',
        description: 'Delete a role of your organization. In every workspace, the people holding it become members. Requires confirm: true.',
        params: rolePath,
        query: z.object({ confirm: confirmation }),
        response: 'none',
    }),
    listWorkspaceRoles: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/roles',
        access: 'read',
        description: 'List the roles a workspace holds: Admin, the roles Rerun names, its own and yours. Give one to a member with its `id` as `roleId`.',
        params: workspacePath,
        response: z.object({ roles: z.array(workspaceRoleViewSchema) }),
    }),
}
