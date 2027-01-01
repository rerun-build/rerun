'use client'

import { track } from '@rerun/analytics/client'
import { QUESTION_ATTEMPTS, questionRetryMs, sleep, withoutLastTurn, writtenBefore } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { listDockChatsAction } from '@/app/api/_actions/dock-chat.actions'
import type { DockChat } from '@/app/api/_services/dock-chat.service'
import { useAgentModel } from '@/hooks/useAgentModel'
import { useEngineConversation, type EngineConversationTransport } from '@/hooks/useEngineConversation'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { isForemanDockEntry } from '@/lib/desktop-shell/coworker-dock'
import { chatAgentIdOf, dockModelOf, dockPendingRequest, dockTextOf, loadDockChat, resumeApiOf, sendApiOf, sendBodyOf, type DockChatSession } from '@/lib/desktop-shell/dock-chat'
import { randomUuid } from '@/lib/random-uuid'

export type DockChatMessage = { id: string; role: 'user' | 'assistant'; text: string }

// What the coworker is doing in the conversation on screen: thinking before its first word, then
// writing the reply that grows at the bottom.
export type DockChatLive = { step: 'thinking' } | { step: 'streaming'; text: string }

type DockChatNotice = 'busy' | 'failed'

const isBusy = (status: string) => status === 'submitted' || status === 'streaming'

function shownMessages(messages: UIMessage[]): DockChatMessage[] {
    return messages.flatMap(message => {
        if (message.role !== 'user' && message.role !== 'assistant') return []
        const text = dockTextOf(message)
        return text ? [{ id: message.id, role: message.role, text }] : []
    })
}

// The run still answering is replayed from its start: what the transcript already holds of its reply
// would show twice.
function beforeRunningReply(messages: UIMessage[]): UIMessage[] {
    let end = messages.length
    while (end > 0 && messages[end - 1].role === 'assistant') end--
    return messages.slice(0, end)
}

/**
 * The conversations of one entry of the dock's rail, the one on screen (its latest when the card opens), and the replies streamed into it.
 * `revision` changes when the main window says something new about the entry (its mood, its last activity, its notes): what the card shows is read again,
 * so a request answered or raised elsewhere shows as it stands.
 */
export function useDockChat(entryId: string, revision: string) {
    const [chats, setChats] = useState<DockChat[] | null>(null)
    // The conversation on screen, kept when the list is read again. `null`: a new one; undefined until the list first comes.
    const [picked, setPicked] = useState<string | null | undefined>(undefined)
    const [loading, setLoading] = useState(false)
    // A run started from another device is answering a question the transcript does not hold yet.
    const [awaitingQuestion, setAwaitingQuestion] = useState(false)
    const [notice, setNotice] = useState<DockChatNotice | null>(null)
    // The conversation the card writes in, ahead of `picked` while a new one is being born.
    const session = useRef<DockChatSession | null>(null)
    const runId = useRef<string | null>(null)
    const opening = useRef(0)
    const reading = useRef(0)
    // Bumped by a send: a transcript read back meanwhile would wipe the message that just left.
    const sending = useRef(0)
    const chatsRef = useRef<DockChat[] | null>(null)
    // Settles the send under way once the hub answers it: accepted, or refused before any reply.
    const settleSend = useRef<((accepted: boolean) => void) | null>(null)
    const settle = useCallback((accepted: boolean) => {
        settleSend.current?.(accepted)
        settleSend.current = null
    }, [])
    const isForeman = isForemanDockEntry({ id: entryId })

    // Only listened to: the model store reads a pick made in the main window again for a key someone
    // listens to, and the transport reads it at send time.
    useAgentModel(chatAgentIdOf(entryId), isForeman ? undefined : (picked ?? undefined))

    const refresh = useCallback(async () => {
        const next = await listDockChatsAction(entryId)
        chatsRef.current = next
        setChats(next)
        setPicked(current => (current === undefined ? (next[0]?.id ?? null) : current))
    }, [entryId])

    useEffect(() => {
        void refresh()
    }, [refresh])

    const transport = useMemo<EngineConversationTransport>(
        () => ({
            api: sendApiOf(entryId),
            // Read at send time: the conversation and the model picked in it may have changed since.
            body: () => {
                const current = session.current ?? { id: null, kind: 'thread' as const }
                return sendBodyOf(entryId, current, dockModelOf(entryId, current.id))
            },
            resumeApi: () => resumeApiOf(entryId, runId.current ?? ''),
            fetch: (async (url: string | URL | Request, init?: RequestInit) => {
                if (init?.method !== 'POST') return fetch(url, init)
                let res: Response
                try {
                    res = await fetch(url, init)
                } catch (error) {
                    settle(false)
                    throw error
                }
                if (!res.ok) {
                    setNotice(res.status === 409 ? 'busy' : 'failed')
                    settle(false)
                    return res
                }
                settle(true)
                runId.current = res.headers.get('X-Run-Id')
                // A new conversation learns its id here; a General another window opened first takes the message.
                const landed = res.headers.get('X-Session-Id')
                if (landed && session.current && session.current.id !== landed) {
                    session.current = { ...session.current, id: landed }
                    setPicked(landed)
                }
                return res
            }) as typeof globalThis.fetch,
        }),
        [entryId, settle]
    )

    // The conversation of the app's chat, without its pages, its chase of a dropped stream nor its
    // catch-up: the card reads its conversation again whenever the main window says it moved.
    const { messages, status, setMessages, resumeStream, stopStream: stop, send: sendToChat } = useEngineConversation({
        chatId: `dock-${entryId}`,
        conversationId: picked ?? null,
        transport,
        onFinish: () => void refresh(),
        // A run that broke off after it started says so too, not only a send the route refused.
        onError: () => {
            setNotice(current => current ?? 'failed')
            settle(false)
        },
    })

    // A conversation's transcript, and a run still answering in it followed again; dropped once another
    // conversation is opened, a message is sent or the conversation is read again. The engine stores the
    // question of a run a moment after it started: until then, the reply that closes the transcript is
    // the previous one, which stays on screen.
    const readBack = useCallback(
        async (sessionId: string) => {
            const ticket = opening.current
            const sent = sending.current
            const read = ++reading.current
            // Said before the transcript is read again: a question missing from it will not come.
            let underWay = false
            for (let attempt = 0; attempt < QUESTION_ATTEMPTS; attempt++) {
                if (attempt > 0) await sleep(questionRetryMs(attempt))
                if (reading.current !== read) return
                const loaded = await loadDockChat(entryId, sessionId)
                const run = loaded.activeRunId ? await readBootPartFor('sessionRunState', sessionId).catch(() => null) : null
                if (opening.current !== ticket || sending.current !== sent || reading.current !== read) return
                // A read that fails during the wait leaves the conversation as it is on screen.
                if (attempt > 0 && loaded.messages.length === 0) continue
                const last = loaded.messages.at(-1)
                const unasked = !!loaded.activeRunId && (last?.role === 'assistant' || writtenBefore(last, run?.startedAt)) && !underWay && attempt < QUESTION_ATTEMPTS - 1
                underWay = run?.underWay === true
                setLoading(false)
                setAwaitingQuestion(unasked)
                setMessages(loaded.activeRunId && !unasked ? beforeRunningReply(loaded.messages) : loaded.messages)
                if (unasked) continue
                if (!loaded.activeRunId) return
                runId.current = loaded.activeRunId
                void resumeStream().catch(() => {})
                return
            }
            setAwaitingQuestion(false)
        },
        [entryId, setMessages, resumeStream]
    )

    useEffect(() => () => void reading.current++, [])

    // Another conversation was picked: its transcript is read back. The one the card itself just started is already on screen.
    useEffect(() => {
        if (picked === undefined || (session.current?.id ?? null) === picked) return
        opening.current++
        void stop()
        runId.current = null
        setNotice(null)
        setAwaitingQuestion(false)
        setMessages([])
        session.current = picked === null ? null : { id: picked, kind: chatsRef.current?.find(item => item.id === picked)?.kind ?? 'thread' }
        setLoading(picked !== null)
        if (picked !== null) void readBack(picked)
    }, [picked, setMessages, readBack, stop])

    const streaming = isBusy(status)
    const busy = streaming || awaitingQuestion

    const readRevision = useRef(revision)
    useEffect(() => {
        if (readRevision.current === revision) return
        readRevision.current = revision
        void refresh()
        // A reply streaming in the card is already the conversation as it stands.
        if (!streaming && !loading && session.current?.id) void readBack(session.current.id)
    }, [revision, streaming, loading, refresh, readBack])

    const hasGeneral = chats?.some(item => item.kind === 'general') ?? false

    // Resolves once the hub answers the send, not once the reply is over: false when it refused it,
    // and the message the card showed goes, for the field to take its text back.
    const send = useCallback(
        async (text: string): Promise<boolean> => {
            if (busy || loading) return false
            setNotice(null)
            // A new conversation is the entry's General until it has one. The Chief of Staff's route needs its id before it exists.
            if (!session.current) {
                const id = isForeman ? randomUuid() : null
                session.current = { id, kind: hasGeneral ? 'thread' : 'general' }
                if (id) setPicked(id)
            }
            const ticket = opening.current
            sending.current++
            const answered = new Promise<boolean>(resolve => {
                settleSend.current = resolve
            })
            // A send already leaving from this card holds this one back, before anything reached the hub.
            if (!sendToChat({ text })) {
                settleSend.current = null
                return false
            }
            const accepted = await answered
            if (accepted) track('desktop_window_message_sent', { window: 'coworker_dock', to: isForeman ? 'chief_of_staff' : 'coworker' })
            // Another conversation was opened meanwhile: the one on screen keeps its messages, and the field what is in it.
            if (opening.current !== ticket) return true
            if (!accepted) setMessages(withoutLastTurn)
            return accepted
        },
        [busy, loading, hasGeneral, isForeman, sendToChat, setMessages]
    )

    const pick = useCallback((sessionId: string | null) => setPicked(sessionId), [])

    const shown = chats?.find(item => item.id === picked) ?? null
    const all = shownMessages(messages)
    const last = messages.at(-1)
    const streamed = streaming && last?.role === 'assistant' ? dockTextOf(last) : ''
    const live: DockChatLive | null = !busy ? null : streamed ? { step: 'streaming', text: streamed } : { step: 'thinking' }

    return {
        chats: chats ?? [],
        shown,
        // A conversation born in the card is picked as soon as its id is known.
        sessionId: picked ?? null,
        // While a reply grows, the bottom of the conversation is the live text, not yet a message.
        messages: live?.step === 'streaming' ? all.slice(0, -1) : all,
        live,
        loading: loading || chats === null,
        // Nothing goes out before the conversation it would land in is known.
        busy: busy || loading || chats === null,
        notice,
        // What the last turn stopped on, unless the conversation no longer waits on it.
        pending: dockPendingRequest(messages, busy || loading, shown?.status ?? null),
        send,
        pick,
    }
}

export type DockChatController = ReturnType<typeof useDockChat>
