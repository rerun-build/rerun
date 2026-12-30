import { mobileApi, type ConversationDecision, type Inbox, type InboxMention, type SystemMessage } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchInbox(caller: Caller): Promise<Inbox> {
    return hub(mobileApi.getInbox, caller)
}

export async function fetchInboxMentions(caller: Caller): Promise<InboxMention[]> {
    return hub(mobileApi.listInboxMentions, caller)
}

export async function fetchSystemMessages(caller: Caller): Promise<SystemMessage[]> {
    return hub(mobileApi.listSystemMessages, caller)
}

export async function markInboxRead(caller: Caller, sessionIds: string[]): Promise<void> {
    await hub(mobileApi.markInboxRead, { ...caller, body: { sessionIds } })
}

export async function fetchConversationDecision(caller: Caller, sessionId: string): Promise<ConversationDecision> {
    return hub(mobileApi.getConversationDecision, { ...caller, params: { id: sessionId } })
}

export async function fetchCheckinPoints(caller: Caller, sessionId: string): Promise<string[]> {
    return (await hub(mobileApi.getCheckinPoints, { ...caller, params: { id: sessionId } })).points
}
