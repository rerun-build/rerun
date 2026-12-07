'use client'

import { useCallback, useMemo, useRef, type RefObject } from 'react'
import { bestEffort } from '@rerun/contracts'

import { cancelRunAction, getRunAction } from '@/app/api/_actions/agent.actions'
import { cancelSessionRunsAction, finalizeSessionAction } from '@/app/api/_actions/session.actions'
import type { ConversationHandle } from '@/components/ai-elements/conversation'
import type { ChatComposerHandle } from '@/components/chat/ChatComposer'
import type { ModelSelection } from '@/hooks/useAgentModel'
import type { ThreadFeed } from '@/hooks/useAgentThreads'
import { useEngineConversation, type EngineConversationTransport } from '@/hooks/useEngineConversation'
import { useGeneralWindow } from '@/hooks/useGeneralWindow'
import { refreshWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { fetchSessionPage, fetchSessionTail } from '@/lib/chat/session-snapshot'
import { browserPermission } from '@/lib/notifications/browser'
import { useNotificationsStore } from '@/stores/notifications.store'

export type AgentChatSessionInsert = {
    id: string
    agentId: string
    originAgentId: string | null
    status: 'working' | 'idle' | 'error'
}

type QueueHandle = {
    length: number
    rebind: (runId: string) => void
    enqueue: (text: string, behindRunId: string | null, options?: { front?: boolean }) => void
}

type CoworkerConversationOptions = {
    uid: string
    active: boolean
    agentId: string
    sessionId: string | null
    // Mutated by the transport when the hub opens the conversation, before the host has re-rendered.
    sessionIdRef: RefObject<string | null>
    authorId: string | undefined
    model: ModelSelection
    // Extra transport body fields injected by the host (e.g. source).
    body?: Record<string, unknown>
    focusMessageId?: string
    threadFeed?: ThreadFeed
    conversationRef: RefObject<ConversationHandle | null>
    composerRef: RefObject<ChatComposerHandle | null>
    queue: QueueHandle
    onSessionCreated: (id: string) => void
    onSessionInserted?: (session: AgentChatSessionInsert) => void
    onSessionStatusChange?: (sessionId: string, status: 'working' | 'idle' | 'error') => void
    onRunFinished?: () => void
}

/**
 * A coworker's conversation on the conversation hook: its route, the conversation and the run the
 * hub names in its answer, the pages of its transcript, and what a send refused or a dropped stream
 * leaves behind.
 */
export function useCoworkerConversation({ uid, active, agentId, sessionId, sessionIdRef, authorId, model, body, focusMessageId, threadFeed, conversationRef, composerRef, queue, onSessionCreated, onSessionInserted, onSessionStatusChange, onRunFinished }: CoworkerConversationOptions) {
    // Read via refs so the transport body picks up the latest pick and host fields without
    // recreating the transport.
    const modelRef = useRef(model)
    modelRef.current = model
    const bodyRef = useRef(body)
    bodyRef.current = body
    const callbacks = useRef({ onSessionCreated, onSessionInserted, onRunFinished, queue })
    callbacks.current = { onSessionCreated, onSessionInserted, onRunFinished, queue }

    const activeRunIdRef = useRef<string | null>(null)

    const interceptFetch = useCallback(
        async (url: string | URL | Request, init?: RequestInit) => {
            const res = await fetch(url, init)
            const newSessionId = res.headers.get('X-Session-Id')
            if (newSessionId && !sessionIdRef.current) {
                sessionIdRef.current = newSessionId
                callbacks.current.onSessionCreated(newSessionId)
                callbacks.current.onSessionInserted?.({ id: newSessionId, agentId, originAgentId: null, status: 'working' })
            }
            const runId = res.headers.get('X-Run-Id')
            if (runId) {
                activeRunIdRef.current = runId
                if (callbacks.current.queue.length > 0) callbacks.current.queue.rebind(runId)
            }
            return res
        },
        [agentId, sessionIdRef]
    )

    const transport = useMemo<EngineConversationTransport>(
        () => ({
            api: '/api/chat',
            body: () => ({ agentId, sessionId: sessionIdRef.current, connectionId: modelRef.current.connectionId, model: modelRef.current.model, effort: modelRef.current.effort, ...bodyRef.current }),
            fetch: interceptFetch as typeof globalThis.fetch,
            resumeApi: () => `/api/chat/resume?agentId=${encodeURIComponent(agentId)}&runId=${encodeURIComponent(activeRunIdRef.current ?? '')}`,
        }),
        [agentId, interceptFetch, sessionIdRef]
    )

    const fetchTail = useCallback((from: string | null, turns?: number) => (sessionId ? fetchSessionTail(sessionId, from, turns) : Promise.resolve(null)), [sessionId])
    const fetchOlder = useCallback((before: string) => (sessionId ? fetchSessionPage(sessionId, before) : Promise.reject(new Error('No conversation'))), [sessionId])

    // The very first message anyone sends is where the browser notification permission is asked
    // for, through the store's one-shot dialog. A run kicked off elsewhere is not a message the
    // user typed, so it stays out of this.
    const askNotificationPermission = useNotificationsStore(state => state.askPermission)

    const conversation = useEngineConversation({
        chatId: `chat-${uid}`,
        conversationId: sessionId,
        transport,
        // Signed here so the bubble carries its author before the transcript is read back.
        authorId,
        model: model.model,
        history: { fetchTail, fetchOlder, seekId: focusMessageId },
        reconnect: ({ readHistoryOrNothing, setRunError }) => {
            const runId = activeRunIdRef.current
            const sid = sessionIdRef.current
            if (!runId || !sid) return null
            return {
                runId,
                getRun: () => getRunAction(agentId, runId),
                fetchMessages: readHistoryOrNothing,
                onSettled: async ({ errored, errorText }) => {
                    // The run's end belongs to the engine's notification: a run that stopped on a card has
                    // already put the session in `awaiting_*`, and settling here must not close that card.
                    await finalizeSessionAction(sid, errored ? 'error' : 'idle', { onlyWhileWorking: true }).catch(() => {})
                    activeRunIdRef.current = null
                    if (errorText) setRunError(errorText)
                },
            }
        },
        catchUp: { channelId: `session-transcript-${uid}`, enabled: active },
        // Scrolling up unsticks the conversation for good, so speaking up has to re-arm the follow:
        // otherwise the message just sent, and the answer streaming under it, land off-screen.
        onSent: () => {
            if (browserPermission() === 'default') askNotificationPermission()
            conversationRef.current?.scrollToBottom()
        },
        // A queued message goes back to waiting rather than into the composer: it left on its own
        // and it will leave on its own again, without asking the user to press send a second time,
        // still first in line. So does a message that ran into a teammate's run: it is new to the
        // agent, and the run holding the conversation is not this person's to stop.
        onRefused: ({ text, queued, teammateRun }) => {
            if (queued || teammateRun) callbacks.current.queue.enqueue(text, teammateRun?.runId ?? activeRunIdRef.current, { front: queued })
            else composerRef.current?.restore(text)
        },
        onFinish: ({ isDisconnect, isError }) => {
            if (!isDisconnect && !isError) void refreshWorkspaceConnections()
            // An installation ends with the agent calling install_complete, which only the engine
            // knows about: re-read it rather than infer the end of the setup from the transcript.
            callbacks.current.onRunFinished?.()
        },
    })
    const generalWindow = useGeneralWindow({ messages: conversation.messages, messageFeed: conversation.conversationWindow, threadFeed, seekId: focusMessageId })

    // Reachable whenever the conversation reads as busy, including after a reload where this tab
    // never streamed anything: without that, a run the provider wedged had no way out at all.
    // Awaited rather than fired and forgotten because `abortRun` frees the engine's session claim
    // before it answers, so this return is what says the next message may go out.
    const { stopRun, stopStream, clearError } = conversation
    const stopCoworkerRun = useCallback(
        (): Promise<boolean> =>
            stopRun(async () => {
                stopStream()
                const runId = activeRunIdRef.current
                const sid = sessionIdRef.current
                activeRunIdRef.current = null
                clearError()
                if (sid) {
                    onSessionStatusChange?.(sid, 'idle')
                    bestEffort(finalizeSessionAction(sid, 'idle'), 'chat: mark the stopped session idle')
                }
                if (runId) {
                    // Covers a run this tab never held the id of: only the engine knows the full list. Awaited
                    // with the stop itself: left running, it lands after a queued message has started its own
                    // run and cancels that one too, so the message never gets an answer.
                    const [, stopped] = await Promise.all([sid ? cancelSessionRunsAction(sid).catch(() => false) : false, cancelRunAction(agentId, runId)])
                    return stopped
                }
                return sid ? cancelSessionRunsAction(sid) : false
            }),
        [stopRun, stopStream, sessionIdRef, agentId, onSessionStatusChange, clearError]
    )

    return { ...conversation, activeRunIdRef, generalWindow, askNotificationPermission, stopCoworkerRun }
}
