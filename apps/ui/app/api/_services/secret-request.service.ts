import 'server-only'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { AccessDeniedError, actorFromContext, type Actor } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { saveSecretsToVault } from '@/app/api/_services/vault-install.service'
import { transformEngineMessages } from '@/lib/chat/engine-history'
import { findPendingHitl, pendingSecrets, pendingSecretVault } from '@/lib/chat-hitl'
import { getSessionMessages, updateAgentKeys } from '@/lib/engine/client'
import { engineSessionOf } from '@/lib/foreman/conversation'

export type SavedVaultEntry = { id: string; name: string }

// Where the values go is read off the pending request on the engine, never from the caller: only the
// Chief of Staff's form can name the Vault, and only the person typing them gives it their rights.
export async function writeRequestedSecrets({ conn, engineAgentId }: Awaited<ReturnType<typeof resolveAgentTarget>>, engineSessionId: string | null, values: Record<string, string>, vaultActor?: Actor): Promise<SavedVaultEntry | null> {
    const messages = engineSessionId ? transformEngineMessages(await getSessionMessages(conn, engineAgentId, engineSessionId)) : []
    const pending = findPendingHitl(messages)
    const requested = new Set(pending?.kind === 'secret' ? pendingSecrets(pending.input).map(secret => secret.key) : [])
    const keys = Object.keys(values)
    if (keys.length === 0 || keys.some(key => !requested.has(key))) throw new AccessDeniedError('secretNotRequested')
    const vault = pending?.kind === 'secret' ? pendingSecretVault(pending.input) : null
    if (!vault) {
        await updateAgentKeys(conn, engineAgentId, { set: values })
        return null
    }
    if (engineAgentId !== FOREMAN_AGENT_ID || !vaultActor) throw new AccessDeniedError('secretNotRequested')
    const item = await saveSecretsToVault(vault, values, vaultActor)
    return { id: item.id, name: item.name }
}

// The answer to a form in a conversation with the Chief of Staff, one of the caller's own threads. Its
// form may send the values to the Vault, with the caller's rights: the answer then names the entry.
export async function answerForemanSecretRequest(ctx: WorkspaceContext, conversationId: string, values: Record<string, string>): Promise<SavedVaultEntry | null> {
    const conversation = await engineSessionOf(ctx, conversationId)
    if (!conversation) throw new AccessDeniedError('secretNotRequested')
    const actor = actorFromContext(ctx)
    return writeRequestedSecrets(await resolveAgentTarget(FOREMAN_AGENT_ID, 'use', actor), conversation.engineSessionId, values, actor)
}
