import { z } from 'zod'

import { connectionUsageSchema, CUSTOM_MODELS_ON_AT_CONNECT, replaceAiConnectionKeyInputSchema } from './connection.js'
import { customHeadersSchema } from './custom-provider.js'
import { confirmation, operation, workspacePath } from './organization-api-schemas.js'

const connectionPath = { ...workspacePath, connectionId: z.string().min(1).max(200).describe('The `id` of the connection, from `list_ai_connections` or from the answer that added it.') }

// The address is tried with the names as they are stored: `fetch` refuses one with spaces around it.
const trimmedHeadersSchema = customHeadersSchema.transform(headers => Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.trim(), value])))

const addWorkspaceAiConnectionSchema = z.object({
    name: z.string().trim().min(1).max(100).describe('The name your client reads in AI providers and in the model pickers.'),
    baseUrl: z.url({ protocol: /^https?$/ }).describe('The address of the OpenAI-compatible server, such as `https://models.example.com/v1`.'),
    apiKey: z.string().trim().min(1).optional().describe('Leave it out for a server that takes requests without one.'),
    models: z.array(z.string().trim().min(1)).min(1).max(CUSTOM_MODELS_ON_AT_CONNECT).optional().describe(`The models to switch on, the default one first. Only the first is tried. Left out, the first ${CUSTOM_MODELS_ON_AT_CONNECT} the server lists.`),
    headers: trimmedHeadersSchema.optional().describe('Headers sent with every request, by name. Never `Authorization`: that one is `apiKey`.'),
    makeDefault: z.boolean().default(true).describe('Whether every coworker without a model of its own runs on it.'),
})
export type AddWorkspaceAiConnection = z.infer<typeof addWorkspaceAiConnectionSchema>

const addedWorkspaceAiConnectionSchema = z.object({
    connectionId: z.string(),
    name: z.string(),
    baseUrl: z.string(),
    models: z.array(z.string()),
    headerNames: z.array(z.string()),
    isDefault: z.boolean(),
})
export type AddedWorkspaceAiConnection = z.infer<typeof addedWorkspaceAiConnectionSchema>

export const aiConnectionOperations = {
    addWorkspaceAiConnection: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/ai-connections',
        access: 'write',
        ownerOnly: true,
        status: 201,
        description:
            'Add your own OpenAI-compatible endpoint to one workspace, as a "Custom endpoint" of its AI providers. The workspace\'s machine calls the address first: one that does not answer, or refuses the key, adds nothing. It becomes the model of every coworker that picked none, unless `makeDefault` is false. The key and the values of the headers are stored on the workspace\'s machine, and never returned by the app nor by this API: use one key per client, so you can revoke it alone. `baseUrl` in the answer is the address that answered, `/v1` added when it was missing. `isDefault: false` when you asked for the default means the connection is there but the default did not change: set it with `set_default_model`, do not add it again. Every call adds a connection: after a timeout, read `list_ai_connections` before you try again. Owner keys only.',
        params: workspacePath,
        body: addWorkspaceAiConnectionSchema,
        response: addedWorkspaceAiConnectionSchema,
    }),
    replaceWorkspaceAiConnectionKey: operation({
        method: 'PUT',
        path: '/workspaces/{workspaceId}/ai-connections/{connectionId}/key',
        access: 'write',
        ownerOnly: true,
        description: 'Replace the key of a custom endpoint of one workspace, to rotate it. Its address, models and headers stay. The new key is stored as it is, without a call to your server: keep the old one valid until a coworker answered on the new one. Custom endpoints only. Owner keys only.',
        params: connectionPath,
        body: replaceAiConnectionKeyInputSchema,
        response: 'none',
    }),
    deleteWorkspaceAiConnection: operation({
        method: 'DELETE',
        path: '/workspaces/{workspaceId}/ai-connections/{connectionId}',
        access: 'write',
        ownerOnly: true,
        description: 'Remove a custom endpoint from one workspace, with its key. `released` lists the coworkers and automations that ran on it, now back on the workspace default, and whether it was that default. Custom endpoints only: what your client connected by signing in stays theirs to remove. Owner keys only.',
        params: connectionPath,
        query: z.object({ confirm: confirmation }),
        response: z.object({ released: connectionUsageSchema }),
    }),
}
