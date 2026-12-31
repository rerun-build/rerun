import { mobileApi, type ConversationPinInput, type WorkspaceConversations } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchWorkspaceConversations(caller: Caller, limit: number): Promise<WorkspaceConversations> {
    return hub(mobileApi.listWorkspaceConversations, { ...caller, query: { limit: String(limit) } })
}

export async function setConversationPin(caller: Caller, input: ConversationPinInput): Promise<void> {
    await hub(mobileApi.setConversationPin, { ...caller, body: input })
}
