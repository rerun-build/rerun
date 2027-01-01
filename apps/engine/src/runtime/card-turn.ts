import { errorMessage, type CardPlace } from '@rerun/contracts'
import { agentExists } from '../agents/loader.js'
import { appendMessage } from '../db/repos/messages.js'
import { createSession, getSession, touchSession } from '../db/repos/sessions.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { waitForFreeConversation, type ConversationWait } from './conversation-free.js'
import { authorMetadata, sendNotification, type NotificationEvent } from './notify.js'
import { claimSession, releaseSession } from './run-control.js'

export type CardTurn = { sessionId: string; toolCallId: string; write: (output: string, wait?: ConversationWait) => Promise<void> }

// Something a person did without asking a model leaves the trace a tool call would: the words they asked
// with, the call, its result. The coworker reads it on its next turn, and every app draws its card.
export async function openCardTurn(agentId: string, { sessionId, message, author }: CardPlace, { title, toolName, input }: { title: string; toolName: string; input: unknown }): Promise<CardTurn> {
    const existing = sessionId ? await getSession(agentId, sessionId) : undefined
    const session = existing ?? (await createSession(agentId, title))
    const tellHub = (event: NotificationEvent) =>
        sendNotification({ event, kind: 'info', agentId, sessionId: session.id, runId: null, message, title, source: 'dashboard', metadata: authorMetadata(author) }).catch(err => logger.warn({ agent: agentId, event, err: errorMessage(err) }, 'the hub was not told of a card'))
    if (!existing) await tellHub('agent.session.created')
    const toolCallId = `card-${newId()}`

    // Its three messages stay together: never in the middle of a run, nor under a question that waits.
    const write = async (output: string, wait?: ConversationWait): Promise<void> => {
        const claim = `card-${newId()}`
        do {
            if (!(await waitForFreeConversation(agentId, session.id, wait)) || !agentExists(agentId)) return
        } while (claimSession(session.id, claim))
        try {
            await appendMessage(agentId, session.id, { role: 'user', content: [{ type: 'text', text: message }] }, author)
            await appendMessage(agentId, session.id, { role: 'assistant', content: [{ type: 'tool-call', toolCallId, toolName, input }] })
            await appendMessage(agentId, session.id, { role: 'tool', content: [{ type: 'tool-result', toolCallId, toolName, output: { type: 'text', value: output } }] })
            await touchSession(agentId, session.id)
        } finally {
            releaseSession(claim)
        }
        await tellHub('agent.session.written')
    }
    return { sessionId: session.id, toolCallId, write }
}
