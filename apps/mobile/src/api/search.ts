import { mobileApi, type ConversationHit } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

// `agentId`: only the conversations with that coworker.
export async function searchConversations(caller: Caller, query: string, agentId?: string): Promise<ConversationHit[]> {
    return hub(mobileApi.searchConversations, { ...caller, query: { q: query, ...(agentId && { agentId }) } })
}
