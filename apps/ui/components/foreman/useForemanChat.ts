'use client'

import { useChat } from '@ai-sdk/react'
import { FOREMAN_AGENT_ID, FOREMAN_INTENT_PART, isToolPart, sleep, toolNameOf, turnOpenerId, type ForemanIntent } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { OrbActivity } from '@/components/foreman/Orb'
import { isForemanClientTool, runForemanClientTool, type ForemanClientGates } from '@/components/foreman/foremanClientTools'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { refreshForemanSurface } from '@/components/foreman/useForemanSurface'
import { getRunAction } from '@/app/api/_actions/agent.actions'
import type { SessionUsageSeed } from '@/app/api/_services/chat.service'
import { reReadAgentsChangedBy } from '@/hooks/useAgentContext'
import { readAgentModel, useAgentModel } from '@/hooks/useAgentModel'
import { useRunReconnect } from '@/hooks/useRunReconnect'
import { useTranscriptCatchUp } from '@/hooks/useTranscriptCatchUp'
import { useConversationWindow } from '@/hooks/useConversationWindow'
import { tailQuery, type TranscriptPage, type TranscriptTail } from '@/lib/chat/session-snapshot'
import { refreshWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { contextStatsOf } from '@/lib/chat/context-stats'
import { ReplayChatTransport, withoutStreamedReply } from '@/lib/chat/replay-transport'
import { historyCovers, needsReconcile } from '@/lib/chat/transcript-reconcile'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { isSubscriptionEntitled, isWorkspaceApiEntitled } from '@rerun/cloud/billing'
import { lastUserText } from '@/lib/chat-payload'
import { PHONE_REQUIRED_MESSAGE } from '@rerun/cloud/phone'
import { findPendingEngineHitl } from '@/lib/foreman/pending-widget'
import { selectForemanOpen, useForemanStore } from '@/stores/foreman.store'
import { useIsWorkspaceAdmin, useSession } from '@/supabase/session/SessionProvider'
import type { EngineSkillProposal } from '@/lib/engine/types'

// The Chief of Staff's chat, on the workspace's engine (app/api/chat/foreman/engine). The engine holds
// the conversation, so only the message being sent travels, a question is answered by the next
// message, and a board gesture arrives as a data part.
//
// The conversation on screen is General or one of its threads, and the chat is keyed on it: switching
// reads the one that takes the screen from the server, as a reload would.

type RestoredConversation = { sessionId: string; messages: UIMessage[]; olderCursor?: string | null; usage?: SessionUsageSeed | null; lastError?: string | null; activeRunId?: string | null; proposals?: EngineSkillProposal[] }

const ENGINE_ROUTE = '/api/chat/foreman/engine'

// The chat's `setMessages` writes into whichever conversation is on screen now, not the one a read
// started for: a read that outlives a switch of thread checks it is still on screen before it writes (RER-654).
const stillOnScreen = (conversationId: string) => useForemanStore.getState().sessionId === conversationId

// What a conversation on screen reads once a run moved it, from its last message of the user on.
async function fetchForemanTail(sessionId: string, from: string | null, turns?: number): Promise<TranscriptTail | null> {
    const res = await fetch(`${ENGINE_ROUTE}/messages?sessionId=${encodeURIComponent(sessionId)}&${tailQuery(from, turns)}`)
    return res.ok ? ((await res.json()) as TranscriptTail) : null
}

async function fetchForemanPage(sessionId: string, before: string): Promise<TranscriptPage> {
    const res = await fetch(`${ENGINE_ROUTE}/messages?sessionId=${encodeURIComponent(sessionId)}&before=${encodeURIComponent(before)}`)
    if (!res.ok) throw new Error(`older messages: ${res.status}`)
    return (await res.json()) as TranscriptPage
}

export function useForemanChat() {
    const sessionId = useForemanStore(state => state.sessionId)
    const surface = useForemanStore(state => state.surface)
    const setActivity = useForemanStore(state => state.setActivity)
    const open = useForemanStore(selectForemanOpen)
    const engaged = useForemanStore(state => state.engaged)
    const { workspace, refreshPhoneStep } = useSession()
    const isAdmin = useIsWorkspaceAdmin()
    const features = useWorkspaceFeatures()

    // A client tool that opens a locked panel has to know it is locked, and the session is a React
    // context. Kept in a ref rather than read in the closure below: useChat holds on to the options
    // it was given, and a workspace read there would be the one of the first render forever.
    const gates = useRef<ForemanClientGates>({ apiEntitled: false, isSandbox: false, isAdmin: false, vaultOpen: false, features })
    useEffect(() => {
        gates.current = { apiEntitled: !!workspace && isWorkspaceApiEntitled(workspace), isSandbox: !!workspace?.is_sandbox, isAdmin, vaultOpen: !!workspace && isSubscriptionEntitled(workspace.subscription_status), managed: isManagedWorkspace(workspace), features }
    }, [workspace, isAdmin, features])

    // The run the engine is streaming, so Stop can end it there and not only close the stream, and a
    // stream that drops can be picked up again. Kept in the store: the transport reads it when it
    // reconnects, long after the render that built it.
    const activeRunId = useForemanStore(state => state.engineRunId)
    const holdRun = useForemanStore(state => state.setEngineRunId)
    const completedRef = useRef(false)
    // The last run a send of this tab started, with the conversation it started in: a message queued
    // behind it follows it, as in a coworker's chat.
    const [sentRunOf, setSentRunOf] = useState<{ sessionId: string; runId: string } | null>(null)
    const sentRunId = sentRunOf?.sessionId === sessionId ? sentRunOf.runId : null
    // Set once the chat exists, which needs the transport first.
    const dropStreamedReplyRef = useRef(() => {})
    const engineTransport = useMemo(
        () =>
            new ReplayChatTransport<UIMessage>(dropStreamedReplyRef, {
                api: '/api/chat/foreman/engine',
                // Read at send time: the transport lives as long as the conversation, and a model picked in
                // the composer has to reach the very next message.
                body: () => ({ sessionId, kind: sessionId === useForemanStore.getState().generalId ? 'general' : 'thread', ...readAgentModel(FOREMAN_AGENT_ID) }),
                prepareSendMessagesRequest: ({ body, messages }) => ({ body: { ...body, text: lastUserText(messages) } }),
                prepareReconnectToStreamRequest: () => ({ api: `/api/chat/resume?agentId=${FOREMAN_AGENT_ID}&runId=${encodeURIComponent(useForemanStore.getState().engineRunId ?? '')}` }),
                fetch: (async (url: string | URL | Request, init?: RequestInit) => {
                    const res = await fetch(url, init)
                    // Only a send names a run. A send the route refused names none, and letting go
                    // of the previous one keeps its failure from being chased as a dropped stream.
                    // A conversation left before its send answered keeps its run to itself: the one
                    // on screen now would stop or chase a run that is not its own.
                    const store = useForemanStore.getState()
                    if (init?.method !== 'POST' || store.sessionId !== sessionId) return res
                    const runId = res.headers.get('X-Run-Id')
                    holdRun(runId)
                    if (runId) setSentRunOf({ sessionId, runId })
                    // Another tab opened General first: the message went to that one, and the column
                    // follows it there, picking up the run it started.
                    const landed = res.headers.get('X-Session-Id')
                    if (landed && landed !== sessionId && sessionId === store.generalId) setTimeout(() => store.setGeneral(landed), 0)
                    return res
                }) as typeof globalThis.fetch,
            }),
        [sessionId, holdRun]
    )

    const engineChat = useChat<UIMessage>({
        id: `engine-${sessionId}`,
        transport: engineTransport,
        experimental_throttle: 80,
        // A gesture the engine foreman makes on the board. Its tool already answered on the engine,
        // so what the browser makes of it goes nowhere.
        onData: part => {
            if (part.type !== FOREMAN_INTENT_PART) return
            const { tool, input } = part.data as ForemanIntent
            if (isForemanClientTool(tool)) runForemanClientTool(tool, input, gates.current)
        },
        onFinish: ({ message, isAbort, isDisconnect, isError }) => {
            if (!isDisconnect && !isError) void refreshWorkspaceConnections()
            reReadAgentsChangedBy(message.parts)
            if (isAbort || isDisconnect || isError) return
            // It just took the name they gave it: every label that names it follows.
            if (message.parts.some(part => isToolPart(part) && toolNameOf(part) === 'set_name' && part.state === 'output-available')) void refreshForemanSurface()
            completedRef.current = true
            holdRun(null)
        },
    })

    const chat = engineChat
    const { status, messages } = chat
    const { sendMessage: sendEngineMessage, stop: stopEngineStream, setMessages: setEngineMessages, resumeStream: resumeEngineStream, clearError: clearEngineError, regenerate: regenerateEngine } = engineChat
    useEffect(() => {
        dropStreamedReplyRef.current = () => setEngineMessages(withoutStreamedReply)
    }, [setEngineMessages])

    // A long conversation holds its last turns, the older ones read as the person scrolls up.
    const messagesRef = useRef(messages)
    useEffect(() => {
        messagesRef.current = messages
    }, [messages])
    const fetchTail = useCallback((from: string | null, turns?: number) => fetchForemanTail(sessionId, from, turns), [sessionId])
    const fetchOlder = useCallback((before: string) => fetchForemanPage(sessionId, before), [sessionId])
    const conversationWindow = useConversationWindow({ conversationId: sessionId, messages, messagesRef, setMessages: setEngineMessages, fetchTail, fetchOlder })
    const { readHistory, applyHistory, openOn } = conversationWindow

    // A thread left keeps its run on the engine but not its stream: still open, its end would call the
    // `onFinish` of the chat on screen and let go of that one's run (RER-654). Only the HTTP stream closes.
    useEffect(() => () => void stopEngineStream(), [stopEngineStream])

    // The failure of a run that ended without this tab watching it: the engine never writes one into
    // the transcript, so it is read off the run when the conversation reopens or a chase gives up.
    // Both are tagged with the conversation they belong to, so a new chat shows none of the last one's.
    const [runErrorOf, setRunErrorOf] = useState<{ sessionId: string; text: string } | null>(null)
    const runError = runErrorOf?.sessionId === sessionId ? runErrorOf.text : null
    const setRunError = useCallback((text: string | null) => setRunErrorOf(text ? { sessionId, text } : null), [sessionId])
    // Usage of the conversation's last finished run, so the gauge shows as soon as it reopens.
    const [usageOf, setUsageOf] = useState<{ sessionId: string; usage: SessionUsageSeed } | null>(null)
    const seededUsage = usageOf?.sessionId === sessionId ? usageOf.usage : null

    const { selection: modelSelection } = useAgentModel(FOREMAN_AGENT_ID)
    const contextStats = useMemo(() => contextStatsOf(messages, seededUsage, modelSelection.model), [messages, seededUsage, modelSelection.model])

    const reconnecting = useRunReconnect({
        error: engineChat.error,
        completedRef,
        start: () => {
            const runId = useForemanStore.getState().engineRunId
            if (!runId) return null
            const conversationId = sessionId
            return {
                runId,
                getRun: () => getRunAction(FOREMAN_AGENT_ID, runId),
                // The stream is gone for good: what the run changed after it dropped is in the transcript,
                // where one turn can take several messages. Nothing comes back once the thread was left.
                fetchMessages: async () => {
                    const transcript = await readHistory().catch(() => [])
                    const turn = transcript.slice(transcript.findLastIndex(message => message.role === 'user') + 1)
                    reReadAgentsChangedBy(turn.flatMap(message => message.parts))
                    return stillOnScreen(conversationId) ? transcript : []
                },
                onSettled: ({ errorText }) => {
                    if (!stillOnScreen(conversationId)) return
                    holdRun(null)
                    if (errorText) setRunError(errorText)
                },
            }
        },
        resumeStream: resumeEngineStream,
        messages,
        setMessages: applyHistory as (messages: never[]) => void,
        clearError: clearEngineError,
    })

    useTranscriptCatchUp({
        idle: engineChat.status === 'ready' && !reconnecting,
        messages: engineChat.messages,
        fetchMessages: readHistory,
        setMessages: applyHistory,
        row: { table: 'sessions', id: sessionId, channelId: `foreman-transcript-${sessionId}`, enabled: true },
    })

    // `streaming` couvre aussi bien un outil qui tourne qu'une réponse qui s'écrit : c'est le dernier
    // bloc du transcript qui départage. La bête parle quand du texte sort, elle réfléchit le reste du
    // temps. Dériver l'état dans le rendu plutôt que dans l'effet évite d'écrire dans le store à
    // chaque token, puisque seul son changement réveille l'effet.
    const tail = messages.at(-1)?.parts.at(-1)
    const activity: OrbActivity = status === 'submitted' ? 'thinking' : status !== 'streaming' ? 'idle' : tail?.type === 'text' && tail.state === 'streaming' ? 'speaking' : 'thinking'

    useEffect(() => {
        setActivity(activity)
    }, [activity, setActivity])

    // Typing instead of answering is an answer too: the next message is the answer.
    const send = useCallback(
        (message: { text: string }, options?: { queued?: boolean }): boolean => {
            setRunErrorOf(null)
            void sendEngineMessage(message, options?.queued ? { body: { queued: true } } : undefined)
            return true
        },
        [sendEngineMessage]
    )

    const answerWidget = useCallback((_tool: string, _toolCallId: string, output: unknown) => void send({ text: String(output) }), [send])

    const [dismissedCallId, setDismissedCallId] = useState<string | null>(null)

    // The question the conversation is stopped on. It waits in the stack and the composer steps
    // aside for it, the way an agent's chat does for its pending ask_user.
    const pendingWidget = useMemo(() => {
        const pending = findPendingEngineHitl(messages, status)
        return pending?.toolCallId === dismissedCallId ? null : pending
    }, [messages, status, dismissedCallId])

    // Closing the stream alone would leave the engine run going, still answering nobody. The session
    // rides along because a tab reloaded mid-run may not hold the id of the run it is looking at.
    // `stopping` stays true until the engine has answered, whichever button asked: the stream flips
    // to ready as soon as it is aborted, and a queued message sent then would start the run the
    // engine is about to sweep.
    const [stopping, setStopping] = useState(false)
    const stop = useCallback(async () => {
        setStopping(true)
        try {
            await stopEngineStream()
            const params = new URLSearchParams({ sessionId })
            const runId = useForemanStore.getState().engineRunId
            if (runId) params.set('runId', runId)
            holdRun(null)
            clearEngineError()
            await fetch(`/api/chat/foreman/engine?${params}`, { method: 'DELETE' }).catch(() => {})
        } finally {
            setStopping(false)
        }
    }, [stopEngineStream, clearEngineError, holdRun, sessionId])

    // Closing a question ends the turn without answering it, the way an agent's chat does.
    const dismissWidget = useCallback(
        (toolCallId: string) => {
            setDismissedCallId(toolCallId)
            void stop()
        },
        [stop]
    )

    // A Chief of Staff that turned the message away because the machine went away under this tab.
    // Asked again, the column follows.
    const turnedAway = !!engineChat.error && /foreman_unavailable/.test(engineChat.error.message)
    useEffect(() => {
        if (turnedAway) void refreshForemanSurface()
    }, [turnedAway])

    // Same on a tab that missed the phone wall: asked again, the wall comes back up.
    const owesPhone = !!engineChat.error && engineChat.error.message.includes(PHONE_REQUIRED_MESSAGE)
    useEffect(() => {
        if (owesPhone) void refreshPhoneStep()
    }, [owesPhone, refreshPhoneStep])

    // The server holds the conversations, so the column reads the one on screen when it first opens
    // and every time another takes its place: General, or a thread by its id. A thread "New
    // conversation" just opened has nothing to read.
    // Adopting the id comes first: useChat is keyed on it, and messages set before the swap would
    // belong to the chat instance the swap throws away. The landing effect sets them once the ids
    // agree.
    const restored = useRef<RestoredConversation | null>(null)
    const [restoredTick, setRestoredTick] = useState(0)
    const readFor = useRef<string | null>(null)
    // Whether the transcript on the server has been read for the conversation on screen. Anything that
    // wants to write the first message has to wait for this, or it writes into a conversation it has
    // not seen. A thread « New conversation » just opened has nothing to wait for.
    const [readDoneFor, setReadDoneFor] = useState<string | null>(null)
    const draftId = useForemanStore(state => state.draftId)
    // No Chief of Staff on an engine to read from: nothing is coming, and the column stops waiting.
    const restoreDone = readDoneFor === sessionId || draftId === sessionId || (surface !== 'engine' && surface !== 'unknown')
    // The skill proposals waiting in the conversation just read, which come with its transcript.
    const [restoredProposals, setRestoredProposals] = useState<{ sessionId: string; rows: EngineSkillProposal[] } | null>(null)
    useEffect(() => {
        // Not before the Foreman is opened or called on from its pill: the column is mounted on every
        // board load, and a transcript carries its tool outputs with it. The 300ms the panel takes to
        // slide in covers the fetch.
        if ((!open && !engaged) || readFor.current === sessionId || surface !== 'engine') return
        readFor.current = sessionId
        const store = useForemanStore.getState()
        if (store.draftId === sessionId) return
        // Read again on each arrival: what the last visit read says nothing of the run holding it now.
        setReadDoneFor(null)
        const general = sessionId === store.generalId
        const url = general ? `${ENGINE_ROUTE}?paged=1` : `${ENGINE_ROUTE}?sessionId=${encodeURIComponent(sessionId)}&paged=1`
        void fetch(url)
            .then(res => (res.ok ? (res.json() as Promise<Partial<RestoredConversation> | null>) : null))
            .then(conversation => {
                // Another conversation took the screen while this one was read.
                if (useForemanStore.getState().sessionId !== sessionId) return
                const id = conversation?.sessionId ?? sessionId
                // General has an id of its own on the server: the draft the column opened on gives way.
                if (general && conversation?.sessionId && conversation.sessionId !== sessionId) {
                    readFor.current = conversation.sessionId
                    useForemanStore.getState().setGeneral(conversation.sessionId)
                }
                if (conversation) setRestoredProposals({ sessionId: id, rows: conversation.proposals ?? [] })
                if (!conversation?.messages?.length) return setReadDoneFor(id)
                restored.current = { ...conversation, sessionId: id, messages: conversation.messages }
                setRestoredTick(tick => tick + 1)
            })
            .catch(() => setReadDoneFor(sessionId))
    }, [open, engaged, surface, sessionId])

    const engineLive = useRef({ messages: engineChat.messages, status: engineChat.status })
    useEffect(() => {
        engineLive.current = { messages: engineChat.messages, status: engineChat.status }
    }, [engineChat.messages, engineChat.status])
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    // A run already in flight when the column reopens: its stream is replayed from the start onto the
    // transcript just restored, and the transcript is read back once it is over so nothing the replay
    // got wrong survives it. The run's status decides, not the id: the replay buffer outlives the run
    // by minutes, and replaying a finished run onto its own persisted answer lands every call twice.
    // A thread left meanwhile stops there: resuming would pick up the run the store holds for the one on
    // screen now, and its transcript would land in it.
    const attachToRun = useCallback(
        async (conversationId: string, runId: string) => {
            const run = await getRunAction(FOREMAN_AGENT_ID, runId).catch(() => null)
            if (!mounted.current || !stillOnScreen(conversationId)) return
            // Over before the chat could attach: the thread holds no run anymore, and a message queued behind it can leave.
            if (run && run.status !== 'running') holdRun(null)
            if (run?.status === 'error' && run.error) setRunError(run.error)
            if (!run || run.status === 'running') await resumeEngineStream().catch(() => {})
            for (let i = 0; i < 5 && mounted.current; i++) {
                const data = await readHistory().catch(() => [])
                const live = engineLive.current
                // A message sent from this tab meanwhile owns the transcript.
                if (!mounted.current || !stillOnScreen(conversationId) || live.status === 'submitted' || live.status === 'streaming') return
                if (!needsReconcile(live.messages)) return
                if (historyCovers(live.messages, data)) {
                    applyHistory(data)
                    return
                }
                await sleep(600)
            }
        },
        [resumeEngineStream, readHistory, applyHistory, setRunError, holdRun]
    )

    useEffect(() => {
        const conversation = restored.current
        if (!conversation || conversation.sessionId !== sessionId) return
        restored.current = null
        setEngineMessages(conversation.messages)
        openOn({ olderCursor: conversation.olderCursor ?? null })
        setUsageOf(conversation.usage ? { sessionId, usage: conversation.usage } : null)
        setRunError(conversation.lastError ?? null)
        if (conversation.activeRunId) {
            holdRun(conversation.activeRunId)
            void attachToRun(conversation.sessionId, conversation.activeRunId)
        }
        // Marked here rather than when the fetch resolves: between the two the transcript is in
        // hand but not in the chat, and anything watching for an empty conversation would fire.
        setReadDoneFor(sessionId)
    }, [sessionId, restoredTick, setEngineMessages, openOn, holdRun, attachToRun, setRunError])

    const regenerate = useCallback(
        (messageId: string) => {
            setRunErrorOf(null)
            void regenerateEngine({ messageId: turnOpenerId(engineLive.current.messages, messageId) ?? messageId })
        },
        [regenerateEngine]
    )

    // The failed turn's message is already in the conversation, on screen and on the engine:
    // regenerating from it sends it again without a second bubble, dropping every step that followed.
    const retryLastTurn = useCallback(() => {
        setRunErrorOf(null)
        void regenerateEngine({ messageId: turnOpenerId(engineLive.current.messages) })
    }, [regenerateEngine])

    // A run paused on its plan carried on by itself: the limit that stopped it is over.
    const dismissError = useCallback(() => {
        setRunErrorOf(null)
        clearEngineError()
    }, [clearEngineError])

    // A stream being chased is not a failure yet: the error only shows once the chase gave up.
    const error = reconnecting ? undefined : chat.error

    const older = useMemo(() => ({ olderLeft: conversationWindow.olderLeft, loading: conversationWindow.loadingOlder, failed: conversationWindow.olderFailed, onLoad: conversationWindow.loadOlder, onRetry: conversationWindow.retryOlder }), [conversationWindow.olderLeft, conversationWindow.loadingOlder, conversationWindow.olderFailed, conversationWindow.loadOlder, conversationWindow.retryOlder])

    return { ...chat, older, readHistory, applyHistory, error, dismissError, stop, stopping, sendMessage: send, regenerate, retryLastTurn, answerWidget, dismissWidget, pendingWidget, restoreDone, restoredProposals, contextStats, runError, reconnecting, activeRunId, sentRunId }
}
