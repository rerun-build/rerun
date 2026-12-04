import { foremanEngineConversationSchema, foremanPageSchema, mobileApi, type Conversation, type ConversationMessage, type ForemanStateResponse } from '@rerun/contracts'

import { hub } from '@/api/client'

type Caller = { accessToken: string; workspaceId: number }

export type ForemanConversation = NonNullable<ReturnType<typeof foremanEngineConversationSchema.parse>>
export type ForemanPage = ReturnType<typeof foremanPageSchema.parse>

export async function fetchForemanState(caller: Caller): Promise<ForemanStateResponse> {
    return hub(mobileApi.getForemanState, caller)
}

export async function fetchForemanEngineFiles(caller: Caller): Promise<boolean> {
    return (await hub(mobileApi.getForemanEngineFiles, caller)).supported
}

// General, the conversation the Foreman's page opens on: null before anyone spoke in it.
export async function fetchForemanConversation(caller: Caller): Promise<ForemanConversation | null> {
    const reply = await hub(mobileApi.getForemanConversation, { ...caller, query: { paged: '1' } })
    return reply && 'sessionId' in reply ? reply : null
}

export async function fetchForemanMessages(caller: Caller, sessionId: string): Promise<ConversationMessage[]> {
    return (await hub(mobileApi.getForemanConversation, { ...caller, query: { sessionId } }))?.messages ?? []
}

// A page of one of the caller's conversations: its last turns (`from` empty), the turns `before` a
// message, or what follows `from` one.
export async function fetchForemanPage(caller: Caller, sessionId: string, { before, from, turns }: { before?: string; from?: string; turns?: number }): Promise<ForemanPage> {
    const query = { sessionId, ...(before ? { before } : { from: from ?? '' }), ...(turns !== undefined && { turns: String(turns) }) }
    return hub(mobileApi.getForemanPage, { ...caller, query })
}

// General and its threads, newest first, in the shape a coworker's conversations have.
export async function fetchForemanConversations(caller: Caller): Promise<Conversation[]> {
    return hub(mobileApi.listForemanConversations, caller)
}

// A hub older than threads only says which run its last conversation has going, and answers the
// others with their transcript alone; so does a conversation whose transcript cannot be read.
export async function fetchForemanActiveRun(caller: Caller, sessionId: string): Promise<string | null> {
    const reply = await hub(mobileApi.getForemanConversation, { ...caller, query: { sessionId, paged: '1' } })
    return reply && 'sessionId' in reply ? (reply.activeRunId ?? null) : null
}

export async function stopForeman(caller: Caller, sessionId: string, runId: string | null): Promise<void> {
    await hub(mobileApi.stopForeman, { ...caller, query: { sessionId, ...(runId ? { runId } : {}) } })
}
