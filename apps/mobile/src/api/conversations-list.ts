import { mobileApi, type WorkspaceConversations } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchWorkspaceConversations(caller: Caller, limit: number): Promise<WorkspaceConversations> {
    return hub(mobileApi.listWorkspaceConversations, { ...caller, query: { limit: String(limit) } })
}
