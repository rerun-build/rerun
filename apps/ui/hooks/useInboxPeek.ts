'use client'

import { FOREMAN_AGENT_ID, type SkillProposal, type SkillProposalDecision } from '@rerun/contracts'
import { useCallback, useEffect, useState } from 'react'

import { peekForemanPendingRequestAction } from '@/app/api/_actions/foreman-conversation.actions'
import { peekPendingRequestAction } from '@/app/api/_actions/session.actions'
import { decideSkillProposalAction } from '@/app/api/_actions/skill-proposal.actions'
import { readAgentModel, readModelPick } from '@/hooks/useAgentModel'
import type { PendingRequestPeek } from '@/lib/chat/pending-request-peek'
import { sendForemanThreadMessage, sendSessionMessage } from '@/lib/chat/send-session-message'
import { resolveSessionId } from '@/lib/notifications/open-conversation'

export type InboxPeek = { state: 'loading' } | { state: 'unreadable' } | { state: 'ready'; sessionId: string; peek: PendingRequestPeek }

export type PeekAnswerOutcome = 'sent' | 'busy' | 'stale' | 'failed'

/** The proposal as the engine left it, which may be a decision taken elsewhere first. */
export type PeekDecisionOutcome = { proposal: SkillProposal } | 'stale' | 'failed'

/** The conversation an inbox entry stands for: a row knows its session, an announcement only the engine's id. */
export type InboxPeekTarget = { agentId: string; sessionId: string | null; engineSessionId: string | null }

// The Chief of Staff's conversations are not sessions of a coworker: they are read through an action of their own.
function readPendingRequest(agentId: string, sessionId: string): Promise<PendingRequestPeek | null> {
    return agentId === FOREMAN_AGENT_ID ? peekForemanPendingRequestAction(sessionId) : peekPendingRequestAction(sessionId)
}

// Reads what a conversation waits on and answers it from the inbox, the way its chat would. Held off
// while `enabled` is false, and read again each time it turns true or `revision` changes: a thread of
// General asks again, and its status alone may have gone there and back between two reads of the list.
// `preread`: what a caller already read with others (the rows of « Needs you »), which this hook then never reads.
export function useInboxPeek({ agentId, sessionId, engineSessionId }: InboxPeekTarget, enabled = true, revision?: string, preread?: InboxPeek) {
    const [ownPeek, setPeek] = useState<InboxPeek>({ state: 'loading' })
    const peek = preread ?? ownPeek
    const reads = enabled && !preread
    // The `revision` the peek was read for: a caller that changes target keeps the previous peek until
    // the next read lands, and can tell the two apart.
    const [peekRevision, setPeekRevision] = useState<string | undefined>(undefined)

    useEffect(() => {
        if (!reads) return
        let cancelled = false
        const load = async (): Promise<InboxPeek> => {
            const resolved = sessionId ?? (engineSessionId ? await resolveSessionId(agentId, engineSessionId) : null)
            if (!resolved) return { state: 'unreadable' }
            const read = await readPendingRequest(agentId, resolved)
            return read ? { state: 'ready', sessionId: resolved, peek: read } : { state: 'unreadable' }
        }
        load()
            .catch((): InboxPeek => ({ state: 'unreadable' }))
            .then(next => {
                if (cancelled) return
                setPeek(next)
                setPeekRevision(revision)
            })
        return () => {
            cancelled = true
        }
    }, [agentId, sessionId, engineSessionId, reads, revision])

    // The card may have stayed open while the question was answered elsewhere: the chat, another tab, a
    // teammate. Read again right before sending, so an answer never lands on a request that is gone.
    const answer = useCallback(
        async (text: string): Promise<PeekAnswerOutcome> => {
            if (peek.state !== 'ready' || !peek.peek.pending) return 'stale'
            const fresh = await readPendingRequest(agentId, peek.sessionId)
            if (fresh?.pending?.toolCallId !== peek.peek.pending.toolCallId) return 'stale'
            // The Chief of Staff's picker knows no conversation: its pick covers the agent (see useAgentModel).
            if (agentId === FOREMAN_AGENT_ID) return sendForemanThreadMessage({ sessionId: peek.sessionId, text, model: readAgentModel(agentId) })
            return sendSessionMessage({ agentId, sessionId: peek.sessionId, text, model: readAgentModel(agentId, peek.sessionId), answering: peek.peek.pending.toolCallId })
        },
        [agentId, peek]
    )

    // No read first: the engine only moves a proposal still waiting, and answers with where it stands.
    const decide = useCallback(
        async (proposalId: string, decision: SkillProposalDecision): Promise<PeekDecisionOutcome> => {
            if (peek.state !== 'ready' || peek.peek.proposal?.id !== proposalId) return 'stale'
            const result = await decideSkillProposalAction(peek.sessionId, proposalId, decision, decision === 'accept' ? readModelPick(agentId, peek.sessionId) : undefined)
            return result.proposal ? { proposal: result.proposal } : 'failed'
        },
        [agentId, peek]
    )

    return { peek, peekRevision, answer, decide }
}
