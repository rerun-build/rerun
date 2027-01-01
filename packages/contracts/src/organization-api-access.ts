import { z } from 'zod'

import { confirmation, operation, organizationWorkspaceIdSchema } from './organization-api-schemas.js'
import { workspaceSettingsInputSchema, workspaceSettingsSchema } from './workspace-features.js'

// The access profiles of the organization API: what the clients of an organization may use, written once
// under a name and given to as many of them as it likes. Assembled into `organizationApi`.

export const ACCESS_PROFILE_NAME_MAX = 40

export const accessProfileSchema = z.object({
    id: z.string(),
    name: z.string(),
    isDefault: z.boolean().describe('The one a new workspace gets.'),
    settings: workspaceSettingsSchema,
    workspaceIds: z.array(z.number().int()).describe('The workspaces on it. One with settings of its own is on none.'),
})
export type AccessProfile = z.infer<typeof accessProfileSchema>

export const accessProfileNameSchema = z.string().trim().min(1).max(ACCESS_PROFILE_NAME_MAX)

// Which profile a workspace is on, null while it has settings of its own.
export const workspaceAccessProfileSchema = z.object({ id: z.string(), name: z.string() }).nullable()

const profilePath = { profileId: z.guid() }

export const accessProfileOperations = {
    listAccessProfiles: operation({
        method: 'GET',
        path: '/access-profiles',
        access: 'read',
        description: 'List the access profiles of your organization, the default one first: what each lets a client use and the workspaces on it.',
        response: z.object({ data: z.array(accessProfileSchema) }),
    }),
    createAccessProfile: operation({
        method: 'POST',
        path: '/access-profiles',
        access: 'write',
        description: 'Write an access profile. No workspace is on it until you put one there with assign_access_profile.',
        body: z.object({ name: accessProfileNameSchema, settings: workspaceSettingsInputSchema }),
        response: accessProfileSchema,
        status: 201,
    }),
    updateAccessProfile: operation({
        method: 'PATCH',
        path: '/access-profiles/{profileId}',
        access: 'write',
        description: 'Change the name or the settings of an access profile: every workspace on it takes the change at once. `isDefault: true` gives it to the workspaces created from now on; the ones you have keep the profile they are on.',
        params: profilePath,
        body: z.object({ name: accessProfileNameSchema.optional(), settings: workspaceSettingsInputSchema.optional(), isDefault: z.literal(true).optional() }),
        response: accessProfileSchema,
    }),
    deleteAccessProfile: operation({
        method: 'DELETE',
        path: '/access-profiles/{profileId}',
        access: 'write',
        description: 'Delete an access profile no workspace is on. The default one stays. Requires confirm: true.',
        params: profilePath,
        query: z.object({ confirm: confirmation }),
        response: 'none',
    }),
    assignAccessProfile: operation({
        method: 'POST',
        path: '/access-profiles/{profileId}/workspaces',
        access: 'write',
        description: 'Put workspaces on an access profile. Each leaves the one it was on, or the settings of its own, at once.',
        params: profilePath,
        body: z.object({ workspaceIds: z.array(organizationWorkspaceIdSchema).min(1).max(500) }),
        response: accessProfileSchema,
    }),
}
