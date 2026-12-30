import 'server-only'

import { reportBestEffortFailure, withoutSpending, type SkillProposal } from '@rerun/contracts'

import { requireLightSessionActor, type Actor } from '@/app/api/_auth/access'
import { getSessionEngineContext } from '@/app/api/_services/chat.service'
import type { Database } from '@/app/api/database.types'
import { transformEngineMessages } from '@/lib/chat/engine-history'
import { openSkillProposal, pendingRequestPeek, type PendingRequestPeek } from '@/lib/chat/pending-request-peek'
import { getSessionMessagePage, listSkillProposals } from '@/lib/engine/client'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'

type AskingConversation = {
    workspaceId: number
    sessionId: string
    messages: readonly { role: string; parts: readonly { type: string }[] }[]
    proposal?: SkillProposal | null
    /** For a caller that does not show the proposal: whether one still waits, read only before the wait is cleared. */
    proposalWaits?: () => Promise<boolean>
}

// A request to spend credits is not theirs to answer once the organization closed them: a conversation
// that waited on nothing else stops asking for someone. Answers whether its row moved.
export async function pendingRequestIn({ workspaceId, sessionId, messages, proposal = null, proposalWaits = async () => proposal !== null }: AskingConversation): Promise<{ peek: PendingRequestPeek; settled: boolean }> {
    const asked = pendingRequestPeek(messages, proposal)
    const { credits } = await workspaceFeaturesOf(workspaceId)
    if (credits) return { peek: asked, settled: false }
    const peek = pendingRequestPeek(withoutSpending(messages), proposal)
    const settled = asked.pending?.kind === 'spend' && !peek.pending && !(await proposalWaits()) && (await clearSpendAttention(sessionId))
    return { peek, settled }
}

async function clearSpendAttention(sessionId: string): Promise<boolean> {
    const { data, error } = await createServiceRoleClient().from('sessions').update<Database['public']['Tables']['sessions']['Update']>({ status: 'idle' }).eq('id', sessionId).eq('status', 'awaiting_approval').select('id')
    if (error) reportBestEffortFailure(error, 'spend request attention not cleared', { sessionId })
    return !!data?.length
}

// What the conversation waits on, read the way the chat would read it when opened: its last turn is
// enough. Without its proposals, the request is still worth showing.
export async function readPendingRequest(sessionId: string, actor?: Actor): Promise<PendingRequestPeek> {
    const caller = actor ?? (await requireLightSessionActor())
    const ctx = await getSessionEngineContext(sessionId, caller)
    if (!ctx || !ctx.engineSessionId) return pendingRequestPeek([])
    const { conn, engineAgentId, engineSessionId } = ctx
    const [lastTurn, proposals] = await Promise.all([getSessionMessagePage(conn, engineAgentId, engineSessionId, { turns: 1 }), listSkillProposals(conn, engineAgentId, engineSessionId).catch(() => [])])
    const { peek } = await pendingRequestIn({ workspaceId: caller.workspaceId, sessionId, messages: transformEngineMessages(lastTurn?.messages ?? []), proposal: openSkillProposal(proposals) })
    return peek
}
