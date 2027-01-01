import { generalThreadPageQuerySchema, generalThreadPageSchema, threadPlacesQuerySchema, threadPlacesSchema } from './conversation.js'
import { hubEndpoint, hubErrorSchema, type HubEndpoint } from './hub-endpoint.js'
import { threadActivitiesSchema } from './run-doing.js'
import { createThreadFolderSchema, fileConversationSchema, renameThreadFolderSchema, threadFolderSchema, threadFoldersSchema } from './thread-folders.js'

// The calls of a coworker's Threads sheet: its places, General's threads and the folders they are filed in.
// Spread into `mobileApi` where they always stood.
export const threadSheetEndpoints = {
    // The threads General hangs between its messages, a page at a time from the newest.
    listGeneralThreads: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/threads', query: generalThreadPageQuerySchema, response: generalThreadPageSchema }),
    // What the coworker is doing right now in each of its running threads, asked again while General is on screen.
    listThreadActivities: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/threads/activity', response: threadActivitiesSchema }),
    // How many threads each place of the Threads sheet holds, one place per routine.
    listThreadPlaces: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/thread-places', query: threadPlacesQuerySchema, response: threadPlacesSchema }),
    // The folders the caller sorts the coworker's conversations into, two levels deep.
    listThreadFolders: hubEndpoint({ method: 'GET', path: '/api/v1/agents/{id}/thread-folders', response: threadFoldersSchema }),
    // 400 for a folder inside a sub-folder, 404 for a parent that is gone, 409 when the machine predates folders.
    createThreadFolder: hubEndpoint({ method: 'POST', path: '/api/v1/agents/{id}/thread-folders', body: createThreadFolderSchema, response: threadFolderSchema, errors: { 400: hubErrorSchema, 404: hubErrorSchema, 409: hubErrorSchema } }),
    renameThreadFolder: hubEndpoint({ method: 'PATCH', path: '/api/v1/agents/{id}/thread-folders/{folderId}', body: renameThreadFolderSchema, response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    // Its sub-folders go with it; the conversations they held go back to their places.
    deleteThreadFolder: hubEndpoint({ method: 'DELETE', path: '/api/v1/agents/{id}/thread-folders/{folderId}', response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
    // Files a conversation in a folder, or takes it out with a null folder.
    fileConversation: hubEndpoint({ method: 'PUT', path: '/api/v1/agents/{id}/conversations/{conversationId}/folder', body: fileConversationSchema, response: 'none', errors: { 404: hubErrorSchema, 409: hubErrorSchema } }),
} satisfies Record<string, HubEndpoint>
