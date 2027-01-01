import { z } from 'zod'

import { aiLevelsInputSchema, aiProfileNameSchema, aiProfileSchema, createModelKeySchema, organizationModelKeySchema, updateModelKeySchema } from './organization-ai-profiles.js'
import { confirmation, operation, organizationWorkspaceIdSchema } from './organization-api-schemas.js'

// The AI profiles of the organization API and the OpenRouter keys their levels are paid with. Assembled into
// `organizationApi`.

const profilePath = { profileId: z.guid() }
const keyPath = { keyId: z.guid() }

export const aiProfileOperations = {
    listAiProfiles: operation({
        method: 'GET',
        path: '/ai-profiles',
        access: 'read',
        description: 'List the AI profiles of your organization, the default one first: the levels the coworkers of a client pick from, what pays for each, and the workspaces on it.',
        response: z.object({ data: z.array(aiProfileSchema) }),
    }),
    createAiProfile: operation({
        method: 'POST',
        path: '/ai-profiles',
        access: 'write',
        ownerOnly: true,
        description: 'Write an AI profile. Each level has an `id` coworkers are pinned on (`rerun-fast`, `rerun-max`, `rerun-smart` for the three Rerun tiers, your own otherwise), a `name`, a `description`, a `model` of OpenRouter and what pays for it: `keyId` names one of your OpenRouter keys (list_model_keys), null spends Rerun credits. On the credits a level is one of the three tiers, on the model Rerun runs for it. No workspace is on the profile until you put one there with assign_ai_profile. Owner keys only.',
        body: z.object({ name: aiProfileNameSchema, levels: aiLevelsInputSchema }),
        response: aiProfileSchema,
        status: 201,
    }),
    updateAiProfile: operation({
        method: 'PATCH',
        path: '/ai-profiles/{profileId}',
        access: 'write',
        ownerOnly: true,
        description: 'Change the name or the levels of an AI profile: every workspace on it takes the change at once. A coworker set on a level you take off runs on the nearest one left. `isDefault: true` gives the profile to the workspaces created from now on; the ones you have keep theirs. Owner keys only.',
        params: profilePath,
        body: z.object({ name: aiProfileNameSchema.optional(), levels: aiLevelsInputSchema.optional(), isDefault: z.literal(true).optional() }),
        response: aiProfileSchema,
    }),
    deleteAiProfile: operation({
        method: 'DELETE',
        path: '/ai-profiles/{profileId}',
        access: 'write',
        ownerOnly: true,
        description: 'Delete an AI profile no workspace is on. The default one stays. Requires confirm: true. Owner keys only.',
        params: profilePath,
        query: z.object({ confirm: confirmation }),
        response: 'none',
    }),
    assignAiProfile: operation({
        method: 'POST',
        path: '/ai-profiles/{profileId}/workspaces',
        access: 'write',
        ownerOnly: true,
        description: 'Put workspaces on an AI profile. Each leaves the one it was on at once, and the models, the cap and the OpenRouter key of its own if it had any. Owner keys only.',
        params: profilePath,
        body: z.object({ workspaceIds: z.array(organizationWorkspaceIdSchema).min(1).max(500) }),
        response: aiProfileSchema,
    }),
    listModelKeys: operation({
        method: 'GET',
        path: '/model-keys',
        access: 'read',
        description: 'List your OpenRouter keys: their name, their last 4 characters, why OpenRouter refuses one if it does, and the AI profiles they pay for.',
        response: z.object({ data: z.array(organizationModelKeySchema) }),
    }),
    createModelKey: operation({
        method: 'POST',
        path: '/model-keys',
        access: 'write',
        ownerOnly: true,
        description: 'Add an OpenRouter key, checked with OpenRouter first and never returned. It pays for nothing until a level of an AI profile names it. Owner keys only.',
        body: createModelKeySchema,
        response: organizationModelKeySchema,
        status: 201,
    }),
    updateModelKey: operation({
        method: 'PATCH',
        path: '/model-keys/{keyId}',
        access: 'write',
        ownerOnly: true,
        description: 'Rename an OpenRouter key or replace it: the levels it pays for run on the new one from their next call. Owner keys only.',
        params: keyPath,
        body: updateModelKeySchema,
        response: organizationModelKeySchema,
    }),
    deleteModelKey: operation({
        method: 'DELETE',
        path: '/model-keys/{keyId}',
        access: 'write',
        ownerOnly: true,
        description: 'Delete an OpenRouter key no AI profile uses. Requires confirm: true. Owner keys only.',
        params: keyPath,
        query: z.object({ confirm: confirmation }),
        response: 'none',
    }),
}
