import type { ModelMessage } from 'ai'
import { sleep } from '@rerun/contracts'
import { agentExists } from '../agents/loader.js'
import { listMessages } from '../db/repos/messages.js'
import { findPendingHitl } from '../tools/builtin/hitl.js'
import { sessionClaim } from './run-control.js'

const CONVERSATION_POLL_MS = 3_000
// A conversation that stays busy this long is not waited on any more.
export const CONVERSATION_GIVE_UP_MS = 12 * 60 * 60 * 1000

// `until`: an absolute deadline, kept across several waits; `giveUpMs` counts from the call otherwise.
export type ConversationWait = { pollMs?: number; giveUpMs?: number; until?: number }

export const conversationDeadline = (wait: ConversationWait): number => wait.until ?? Date.now() + (wait.giveUpMs ?? CONVERSATION_GIVE_UP_MS)

export async function storedPendingHitl(agentId: string, sessionId: string) {
    const stored = await listMessages(agentId, sessionId)
    return findPendingHitl(stored.map(message => ({ role: message.role, content: JSON.parse(message.contentJson) })) as ModelMessage[])
}

// A run in flight, or a card waiting for the person: a message landing under that card would read as
// their answer.
export async function conversationBusy(agentId: string, sessionId: string): Promise<boolean> {
    if (sessionClaim(sessionId)) return true
    return (await storedPendingHitl(agentId, sessionId)) !== null
}

// False once the conversation stayed busy past the give-up delay. A coworker deleted meanwhile ends
// the wait before its database is read again, which would bring its folder back: the caller checks
// `agentExists` before reading anything.
export async function waitForFreeConversation(agentId: string, sessionId: string, wait: ConversationWait = {}): Promise<boolean> {
    const deadline = conversationDeadline(wait)
    while (agentExists(agentId) && (await conversationBusy(agentId, sessionId))) {
        if (Date.now() > deadline) return false
        await sleep(wait.pollMs ?? CONVERSATION_POLL_MS)
    }
    return true
}
