import {
    mobileApi,
    type AiConnectionsView,
    type ClaudeSignInFinishInput,
    type ClaudeSignInStart,
    type CodexSignInPoll,
    type CodexSignInPollInput,
    type CodexSignInStart,
    type ConnectionUsage,
    type CreateAiConnectionInput,
    type GrokSignInPoll,
    type GrokSignInPollInput,
    type GrokSignInStart,
    type KimiSignInPoll,
    type KimiSignInPollInput,
    type KimiSignInStart,
    type AntigravitySignInFinishInput,
    type AntigravitySignInStart,
    type UpdateConnectionInput,
    type WorkspaceDefaultInput,
    type MicrosoftSignInStart,
    type MicrosoftSignInStatus,
} from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchAiConnections(caller: Caller): Promise<AiConnectionsView> {
    return hub(mobileApi.listAiConnections, caller)
}

export async function createAiConnection(caller: Caller, input: CreateAiConnectionInput): Promise<string> {
    return (await hub(mobileApi.createAiConnection, { ...caller, body: input })).connectionId
}

export async function updateAiConnection(caller: Caller, connectionId: string, patch: UpdateConnectionInput): Promise<void> {
    await hub(mobileApi.updateAiConnection, { ...caller, params: { id: connectionId }, body: patch })
}

export async function replaceAiConnectionKey(caller: Caller, connectionId: string, apiKey: string): Promise<void> {
    await hub(mobileApi.replaceAiConnectionKey, { ...caller, params: { id: connectionId }, body: { apiKey } })
}

export async function fetchAiConnectionUsage(caller: Caller, connectionId: string): Promise<ConnectionUsage> {
    return hub(mobileApi.getAiConnectionUsage, { ...caller, params: { id: connectionId } })
}

export async function deleteAiConnection(caller: Caller, connectionId: string): Promise<void> {
    await hub(mobileApi.deleteAiConnection, { ...caller, params: { id: connectionId } })
}

export async function setWorkspaceDefault(caller: Caller, choice: WorkspaceDefaultInput): Promise<void> {
    await hub(mobileApi.setWorkspaceDefaultModel, { ...caller, body: choice })
}

export async function startClaudeSignIn(caller: Caller): Promise<ClaudeSignInStart> {
    return hub(mobileApi.startClaudeSignIn, caller)
}

export async function finishClaudeSignIn(caller: Caller, input: ClaudeSignInFinishInput): Promise<string> {
    return (await hub(mobileApi.finishClaudeSignIn, { ...caller, body: input })).connectionId
}

export async function startCodexSignIn(caller: Caller): Promise<CodexSignInStart> {
    return hub(mobileApi.startCodexSignIn, caller)
}

export async function pollCodexSignIn(caller: Caller, input: CodexSignInPollInput): Promise<CodexSignInPoll> {
    return hub(mobileApi.pollCodexSignIn, { ...caller, body: input })
}

export async function startGrokSignIn(caller: Caller): Promise<GrokSignInStart> {
    return hub(mobileApi.startGrokSignIn, caller)
}

// The hub stores the approval itself: what comes back is the connection, never a token.
export async function pollGrokSignIn(caller: Caller, input: GrokSignInPollInput): Promise<GrokSignInPoll> {
    return hub(mobileApi.pollGrokSignIn, { ...caller, body: input })
}

export async function startKimiSignIn(caller: Caller): Promise<KimiSignInStart> {
    return hub(mobileApi.startKimiSignIn, caller)
}

// The machine stores the approval itself, as for Grok: what comes back is the connection.
export async function pollKimiSignIn(caller: Caller, input: KimiSignInPollInput): Promise<KimiSignInPoll> {
    return hub(mobileApi.pollKimiSignIn, { ...caller, body: input })
}

// The machine runs Google's sign-in: the app opens the link, then sends the code Google shows. The
// machine creates the connection itself: what comes back is its id, never a token.
export async function startAntigravitySignIn(caller: Caller): Promise<AntigravitySignInStart> {
    return hub(mobileApi.startAntigravitySignIn, caller)
}

export async function finishAntigravitySignIn(caller: Caller, input: AntigravitySignInFinishInput): Promise<string> {
    return (await hub(mobileApi.finishAntigravitySignIn, { ...caller, body: input })).connectionId
}

// The machine runs Microsoft's device code sign-in: the person types a short code on Microsoft's page in
// their own browser, and the app polls where it stands. The machine creates the connection itself: what
// comes back is its id, never a token.
export async function startMicrosoftSignIn(caller: Caller, connectionId?: string): Promise<MicrosoftSignInStart> {
    return hub(mobileApi.startMicrosoftSignIn, { ...caller, body: connectionId ? { connectionId } : {} })
}

export async function pollMicrosoftSignIn(caller: Caller, ticket: string): Promise<MicrosoftSignInStatus> {
    return hub(mobileApi.pollMicrosoftSignIn, { ...caller, body: { ticket } })
}
