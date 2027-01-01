'use client'

import { useChat } from '@ai-sdk/react'
import { contextStatsOf, conversationTokensOf, QUESTION_ATTEMPTS, QUESTION_QUICK_ATTEMPTS, questionRetryMs, REQUEST_ALREADY_ANSWERED, runUnderWay, sleep, turnOpenerId, withoutLastTurn, withoutSpending, type UsageSeed } from '@rerun/contracts'
import type { ChatOnDataCallback, ChatOnErrorCallback, ChatOnFinishCallback, UIMessage } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { getRunAction } from '@/app/api/_actions/agent.actions'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useConversationWindow } from '@/hooks/useConversationWindow'
import { useRunReconnect, type RunReconnectTarget } from '@/hooks/useRunReconnect'
import { useTranscriptCatchUp } from '@/hooks/useTranscriptCatchUp'
import { classifyChatError, teammateRunOf, unwrapChatError } from '@/lib/chat-error'
import { lastUserText } from '@/lib/chat-payload'
import { ReplayChatTransport, withoutStreamedReply } from '@/lib/chat/replay-transport'
import type { TranscriptPage, TranscriptTail } from '@/lib/chat/session-snapshot'
import { historyCovers, needsReconcile, showsNewQuestion, userTurns } from '@/lib/chat/transcript-reconcile'

const HISTORY_RETRY_MS = 600
const RECONCILE_ATTEMPTS = 5

const readRun = (agentId: string, runId: string) => getRunAction(agentId, runId).catch(() => null)

// The hub refused an answer sent from a card the conversation no longer waits on (RER-1510).
const answeredElsewhere = (error: Error | undefined) => !!error && unwrapChatError(error.message) === REQUEST_ALREADY_ANSWERED

const NO_TAIL = () => Promise.resolve(null)
const NO_OLDER = () => Promise.reject(new Error('No conversation'))

export type EngineConversationTransport = {
    // The route a message is posted to.
    api: string
    // Read when a message leaves: the model picked or the conversation opened since reach the next one.
    body: () => Record<string, unknown>
    // Read when a dropped stream is picked up again, long after the render that built the transport.
    resumeApi: () => string
    fetch?: typeof globalThis.fetch
}

// A send the engine refused because the conversation still holds a run, handed back rather than lost.
export type RefusedSend = { text: string; queued: boolean; teammateRun: { runId: string | null } | null }

type EngineRun = Awaited<ReturnType<typeof getRunAction>>

type ReconnectTools = { readHistoryOrNothing: () => Promise<UIMessage[]>; setRunError: (text: string | null) => void }

type AttachOptions = {
    // False once the conversation the run belongs to left the screen.
    stillHere?: () => boolean
    // What the engine says of the run, before its stream is replayed, and once it ended while its question was waited for.
    onRun?: (run: EngineRun | null) => void
    // A message sent from this tab meanwhile owns the transcript.
    sending?: () => boolean
    // Started from another device or by a teammate: its question may not be on screen yet.
    askedElsewhere?: boolean
}

type EngineConversationOptions = {
    chatId: string
    // The conversation on screen, null while a new one has no id yet.
    conversationId: string | null
    // A new object makes a new transport: the caller keeps it for as long as the conversation it posts to.
    transport: EngineConversationTransport
    // Signs the messages of a conversation several members may write in.
    authorId?: string
    // The model the context gauge measures against.
    model?: string
    // The turns of a long conversation read a page at a time. Without it the conversation is what was set.
    history?: { fetchTail: (from: string | null, turns?: number) => Promise<TranscriptTail | null>; fetchOlder: (before: string) => Promise<TranscriptPage>; seekId?: string }
    // The run a dropped stream is chased on, null when there is none. Without it a dropped stream is a
    // plain failure.
    reconnect?: (conversation: ReconnectTools) => RunReconnectTarget | null
    // Reads the conversation back when its row moves, for a run this tab did not start.
    catchUp?: boolean
    // A message was handed to the chat.
    onSent?: () => void
    onRefused?: (refused: RefusedSend) => void
    onFinish?: ChatOnFinishCallback<UIMessage>
    onData?: ChatOnDataCallback<UIMessage>
    onError?: ChatOnErrorCallback
}

/**
 * The conversation of a coworker or of the Chief of Staff with the engine, whatever surface shows it:
 * only the message being sent travels, a dropped stream is replayed and chased, the older turns are
 * read as the person scrolls up, a run already in flight is attached to, and a send the engine refused
 * for a run in flight is handed back.
 */
export function useEngineConversation({ chatId, conversationId, transport, authorId, model, history, reconnect, catchUp, onSent, onRefused, onFinish, onData, onError }: EngineConversationOptions) {
    const callbacks = useRef({ onSent, onRefused, onFinish, onData, onError })
    callbacks.current = { onSent, onRefused, onFinish, onData, onError }

    // Set once the chat exists, which needs the transport first.
    const dropStreamedReplyRef = useRef(() => {})
    const chatTransport = useMemo(
        () =>
            new ReplayChatTransport<UIMessage>(dropStreamedReplyRef, {
                api: transport.api,
                body: transport.body,
                // Send the message being posted, never the transcript: the engine holds the
                // conversation, and a research session's tool outputs alone blow past the 10MB
                // body cap the Next proxy enforces on /api/chat.
                prepareSendMessagesRequest: ({ body, messages }) => ({ body: { ...body, text: lastUserText(messages) } }),
                fetch: transport.fetch,
                prepareReconnectToStreamRequest: () => ({ api: transport.resumeApi() }),
            }),
        [transport]
    )

    const completedRef = useRef(false)
    const chat = useChat<UIMessage>({
        id: chatId,
        transport: chatTransport,
        // A chunk lands far more often than a frame: without this the whole transcript is
        // reconciled at the rate the tokens arrive, which a long conversation cannot keep up with.
        experimental_throttle: 80,
        onFinish: finish => {
            if (!finish.isAbort && !finish.isDisconnect && !finish.isError) completedRef.current = true
            callbacks.current.onFinish?.(finish)
        },
        onData: part => callbacks.current.onData?.(part),
        onError: error => callbacks.current.onError?.(error),
    })
    const { messages, setMessages, sendMessage: sendChatMessage, regenerate: regenerateChat, status, error, clearError, resumeStream, stop: stopStream } = chat

    useEffect(() => {
        dropStreamedReplyRef.current = () => setMessages(withoutStreamedReply)
    }, [setMessages])

    const messagesRef = useRef(messages)
    useEffect(() => {
        messagesRef.current = messages
    }, [messages])

    const mountedRef = useRef(true)
    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    // Usage of the conversation as the hub read it with the transcript on screen, so the context gauge
    // shows as soon as it reopens: the transcript read back carries no usage of its own. A tail put on
    // screen brings its own.
    const [seededUsage, setSeededUsage] = useState<UsageSeed | null>(null)
    // A long conversation holds its last turns, the older ones read as the person scrolls up.
    const conversationWindow = useConversationWindow({ conversationId, messages, messagesRef, setMessages, fetchTail: history?.fetchTail ?? NO_TAIL, fetchOlder: history?.fetchOlder ?? NO_OLDER, seekId: history?.seekId, onUsage: setSeededUsage })
    const { readHistory, applyHistory } = conversationWindow
    const readHistoryOrNothing = useCallback(() => readHistory().catch(() => []), [readHistory])

    // Terminal run error (e.g. missing API key) surfaced to the user. Kept in its own state because
    // the reconnect flow clears the chat's own `error`, and because a genuine run failure must stay
    // visible rather than be swallowed as a drop. It belongs to the conversation it was read for.
    const [runError, setRunError] = useState<string | null>(null)
    useEffect(() => {
        setRunError(null)
        setSeededUsage(null)
    }, [conversationId])
    const contextStats = useMemo(() => contextStatsOf(messages, seededUsage, model), [messages, model, seededUsage])
    const conversationTokens = useMemo(() => conversationTokensOf(messages, seededUsage), [messages, seededUsage])

    const reconnecting = useRunReconnect({
        error,
        completedRef,
        start: () => (answeredElsewhere(error) ? null : (reconnect?.({ readHistoryOrNothing, setRunError }) ?? null)),
        resumeStream,
        messages,
        setMessages: applyHistory as (messages: never[]) => void,
        clearError,
    })

    // The chat stays `ready` until the stream it asked for again answers: a reply read back meanwhile
    // would show once more under the replay.
    const replayingRef = useRef(false)
    useTranscriptCatchUp({
        idle: status === 'ready' && !reconnecting,
        messages,
        fetchMessages: readHistory,
        setMessages: read => {
            if (!replayingRef.current) applyHistory(read)
        },
        row: { id: conversationId, enabled: !!catchUp },
    })

    // Every message funnels through here, so this is where a duplicate send is stopped: a second one
    // would start a second run on the same conversation, both replying to the same history and
    // stepping on each other. Latched on a ref because `status` only flips on the next render, well
    // after two callbacks fired from the same one have both read it. A new chat starts free.
    const sendingRef = useRef(false)
    useEffect(() => {
        if (status === 'ready' || status === 'error') sendingRef.current = false
    }, [status, chatId])

    // What the last send carried, and whether it came from the queue. A conversation that refuses the
    // message has to give it back rather than swallow it.
    const lastSentRef = useRef<{ text: string; queued: boolean } | null>(null)
    const forgetLastSent = useCallback(() => {
        lastSentRef.current = null
    }, [])

    // Returns whether the message was handed to the chat: a refused send is not a lost one, and the
    // queue has to know so it can keep holding what it was about to let go of.
    const send = useCallback(
        (message: { text: string }, options?: { body?: Record<string, unknown> }): boolean => {
            if (sendingRef.current || status === 'submitted' || status === 'streaming') return false
            sendingRef.current = true
            lastSentRef.current = { text: message.text, queued: options?.body?.queued === true }
            sendChatMessage(authorId ? { ...message, metadata: { authorId } } : message, options)
            callbacks.current.onSent?.()
            return true
        },
        [sendChatMessage, status, authorId]
    )

    // A message edited, a reply asked again or a failed turn sent again: the engine drops what followed
    // and the message of the user leaves again in its place.
    const regenerate = useCallback(
        (options: { messageId?: string; body?: Record<string, unknown> }): boolean => {
            if (sendingRef.current || status === 'submitted' || status === 'streaming') return false
            sendingRef.current = true
            lastSentRef.current = null
            // A message the chat no longer holds is refused before any request: nothing is in flight.
            void Promise.resolve(regenerateChat(options)).catch(() => {
                sendingRef.current = false
            })
            return true
        },
        [regenerateChat, status]
    )

    // The failed turn's message is already in the conversation, on screen and on the engine:
    // regenerating from it sends it again without a second bubble, dropping every step that followed.
    const retryLastTurn = useCallback(() => regenerate({ messageId: turnOpenerId(messagesRef.current) }), [regenerate])

    // The engine refused the send because the conversation still holds a run. The text would
    // otherwise be dropped server-side and never seen again.
    useEffect(() => {
        if (!error || classifyChatError(unwrapChatError(error.message)) !== 'run_in_flight') return
        const sent = lastSentRef.current
        lastSentRef.current = null
        if (!sent) return
        callbacks.current.onRefused?.({ ...sent, teammateRun: teammateRunOf(error.message) })
    }, [error])

    // The card was answered from the island, the inbox, a phone or by a teammate while this chat still
    // showed it: nothing left. The answer just put on screen goes first, so a read that fails never
    // shows it as sent; the conversation read again shows the one given and what followed.
    useEffect(() => {
        if (!answeredElsewhere(error)) return
        lastSentRef.current = null
        clearError()
        setMessages(withoutLastTurn)
        void readHistoryOrNothing().then(read => {
            if (read.length > 0 && mountedRef.current) applyHistory(read)
        })
    }, [error, clearError, setMessages, readHistoryOrNothing, applyHistory])

    // `stopping` is true from the click to the engine's answer, whichever button asked: a queued
    // message waits behind it.
    const [stopping, setStopping] = useState(false)
    const stopRun = useCallback(async (cancel: () => Promise<boolean>): Promise<boolean> => {
        setStopping(true)
        try {
            return await cancel()
        } finally {
            setStopping(false)
        }
    }, [])

    // Puts the question of a run started elsewhere on screen before its reply is replayed: replayed first,
    // the reply would take the place of the last one this tab streamed. False when there is nothing to
    // replay anymore: the run ended meanwhile, or this chat left it.
    const questionShown = useCallback(
        async (agentId: string, runId: string, { run: found, following, before, onEnded }: { run: EngineRun | null; following: () => boolean; before: UIMessage[]; onEnded: AttachOptions['onRun'] }): Promise<boolean> => {
            let known = found
            for (let attempt = 0; attempt < QUESTION_ATTEMPTS; attempt++) {
                const quick = attempt < QUESTION_QUICK_ATTEMPTS
                if (attempt > 0) await sleep(questionRetryMs(attempt))
                if (!following()) return false
                // Said before the read: a question missing from it will not come.
                const underWay = runUnderWay(known)
                const read = await readHistoryOrNothing()
                if (!following()) return false
                const live = messagesRef.current
                const asked = showsNewQuestion(live, read, known?.startedAt)
                const replied = read.at(-1)?.role === 'assistant'
                const answered = !asked && (userTurns(read) > userTurns(live) || (replied && live.at(-1)?.role === 'user'))
                const last = underWay || attempt === QUESTION_ATTEMPTS - 1
                if (asked || answered || (last && historyCovers(live, read))) applyHistory(read)
                if (asked) return true
                // A reply this chat did not have when it attached is stored: the run is over, or about to be.
                const over = replied && (before.at(-1)?.role !== 'assistant' || userTurns(read) > userTurns(before))
                const run = quick && !over && !underWay ? null : await readRun(agentId, runId)
                if (!following()) return false
                if (run && run.status !== 'running') {
                    onEnded?.(run)
                    return false
                }
                if (underWay && read.length > 0) return true
                known = run ?? known
            }
            return true
        },
        [readHistoryOrNothing, applyHistory]
    )

    // A run already in flight when the conversation opens: its stream is replayed from the start, and
    // the transcript is read back once it is over so nothing the replay got wrong survives it. The run's
    // status decides, not its id: the replay buffer outlives the run by minutes, and replaying a
    // finished run onto its own persisted answer lands every tool call twice (the SDK matches streamed
    // `dynamic-tool` parts by type, never the static `tool-<name>` parts the history gave it).
    const attachToRun = useCallback(
        async (agentId: string, runId: string, { stillHere = () => true, onRun, sending = () => sendingRef.current, askedElsewhere = false }: AttachOptions = {}) => {
            const before = messagesRef.current
            const run = await readRun(agentId, runId)
            if (!mountedRef.current || !stillHere()) return
            onRun?.(run)
            const running = !run || run.status === 'running'
            // The failure of the turn before is over: another one is being answered.
            if (running && askedElsewhere) setRunError(null)
            const replay = running && (!askedElsewhere || (await questionShown(agentId, runId, { run, following: () => mountedRef.current && stillHere() && !sending(), before, onEnded: onRun })))
            if (replay) {
                replayingRef.current = true
                await resumeStream()
                    .catch(() => {})
                    .finally(() => (replayingRef.current = false))
            }
            // The engine writes the assistant row after its stream closed, so the transcript can lag
            // the replay by a moment. The live transcript is read after the fetch, once React has
            // rendered the replay's last write.
            for (let i = 0; i < RECONCILE_ATTEMPTS && mountedRef.current; i++) {
                const data = await readHistoryOrNothing()
                if (!mountedRef.current || !stillHere() || sending()) return
                const live = messagesRef.current
                if (!needsReconcile(live)) return
                if (historyCovers(live, data)) {
                    applyHistory(data)
                    return
                }
                await sleep(HISTORY_RETRY_MS)
            }
        },
        [resumeStream, readHistoryOrNothing, applyHistory, questionShown]
    )

    const credits = useWorkspaceFeature('credits')
    const shown = useMemo(() => (credits ? messages : withoutSpending(messages)), [credits, messages])

    return {
        messages: shown,
        setMessages,
        status,
        // Read again rather than shown: the effect above clears it before anyone acts on it.
        error: answeredElsewhere(error) ? undefined : error,
        clearError,
        resumeStream,
        stopStream,
        messagesRef,
        mountedRef,
        conversationWindow,
        readHistory,
        readHistoryOrNothing,
        applyHistory,
        reconnecting,
        runError,
        setRunError,
        setSeededUsage,
        contextStats,
        conversationTokens,
        send,
        regenerate,
        retryLastTurn,
        forgetLastSent,
        sendingRef,
        stopping,
        stopRun,
        attachToRun,
    }
}
