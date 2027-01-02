'use client'

import { bestEffort, sleep } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'

import { useRoutineRuns } from '@/components/chat/routine-runs/useRoutineRuns'
import type { useEngineConversation } from '@/hooks/useEngineConversation'
import { useSessionRows } from '@/hooks/useSessionRows'
import type { useSkillProposals } from '@/hooks/useSkillProposals'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { dropKeptConversation, isReadBack, keepConversation, keptConversation, withSent } from '@/lib/chat/kept-conversations'
import { fetchSessionSnapshot } from '@/lib/chat/session-snapshot'
import { readUntilAnswered } from '@/lib/reads/read-until-answered'

const HISTORY_RETRY_MS = 600

type EngineConversation = ReturnType<typeof useEngineConversation>

type CoworkerHistoryOptions = {
    active: boolean
    agentId: string
    sessionId: string | null
    // The conversation to show is still being looked up (General's): its history is on its way, not empty.
    sessionPending: boolean
    sessionWorking: boolean
    initialRunId?: string | null
    sessionIdRef: RefObject<string | null>
    activeRunIdRef: RefObject<string | null>
    conversation: Pick<EngineConversation, 'messages' | 'setMessages' | 'status' | 'messagesRef' | 'mountedRef' | 'readHistoryOrNothing' | 'applyHistory' | 'attachToRun' | 'setSeededUsage' | 'conversationWindow' | 'sendingRef'>
    proposals: Pick<ReturnType<typeof useSkillProposals>, 'seed' | 'refresh'>
    // A failure the engine read back, shown unless it is over by now.
    showReplayedRunError: (error: string) => void
}

/**
 * What a coworker's conversation reads when it opens: its snapshot (the last turns, the usage of its
 * last run, its skill proposals, the failure of a run nobody watched), or the run it is opened on, and
 * any run already in flight, attached to so its stream is replayed. One shown before opens on what it last
 * held (`shown`), until it is read again.
 */
export function useCoworkerHistory({ active, agentId, sessionId, sessionPending, sessionWorking, initialRunId, sessionIdRef, activeRunIdRef, conversation, proposals, showReplayedRunError }: CoworkerHistoryOptions) {
    const { messages, setMessages, status, messagesRef, mountedRef, readHistoryOrNothing, applyHistory, attachToRun, setSeededUsage, conversationWindow, sendingRef } = conversation
    const { openOn } = conversationWindow

    const [historyLoading, setHistoryLoading] = useState(false)
    const historyLoadedRef = useRef<string | null>(null)
    const [historyReadFor, setHistoryReadFor] = useState<string | null>(null)
    const [answeredFor, setAnsweredFor] = useState<string | null>(null)
    // The session whose snapshot is on its way: it answers the active-run question too, so the
    // separate lookup below waits for it instead of racing it.
    const [snapshotPendingFor, setSnapshotPendingFor] = useState<string | null>(null)
    const sessionWorkingRef = useRef(sessionWorking)
    const seedProposalsRef = useRef(proposals.seed)
    const refreshProposalsRef = useRef(proposals.refresh)
    useEffect(() => {
        sessionWorkingRef.current = sessionWorking
        seedProposalsRef.current = proposals.seed
        refreshProposalsRef.current = proposals.refresh
    })
    const proposalsLoadedRef = useRef<string | null>(null)
    const [attachRunId, setAttachRunId] = useState<string | null>(initialRunId ?? null)
    const attachedRunRef = useRef<string | null>(null)

    // The run the engine said holds the conversation when its history was read: what a queue found
    // waiting at load is judged against, before the board has read its sessions.
    const [snapshotRun, setSnapshotRun] = useState<{ sessionId: string; runId: string | null } | null>(null)
    useEffect(() => {
        if (!active || !sessionId || historyLoadedRef.current === sessionId || messages.length > 0) return
        // A kickoff conversation: the attach further down owns its first read (retried until the
        // engine has stored the message, then the replay of the stream).
        if (initialRunId) return
        historyLoadedRef.current = sessionId
        setHistoryLoading(true)
        setSnapshotPendingFor(sessionId)
        fetchSessionSnapshot(sessionId)
            .then(snapshot => {
                // A run attached while this fetch was in flight: the transcript is the stream's
                // now, and writing the persisted history back would wipe what it has emitted.
                if (snapshot.messages.length > 0 && !attachedRunRef.current) {
                    setMessages(held => withSent(snapshot.messages as UIMessage[], held))
                    openOn(snapshot)
                }
                if (!snapshot.unread) {
                    if (snapshot.messages.length === 0) dropKeptConversation(sessionId)
                    setAnsweredFor(sessionId)
                }
                if (snapshot.usage) setSeededUsage(snapshot.usage)
                seedProposalsRef.current(sessionId, snapshot.proposals)
                proposalsLoadedRef.current = sessionId
                setSnapshotRun({ sessionId, runId: snapshot.activeRunId ?? null })
                if (sessionIdRef.current !== sessionId) return
                // The engine never writes a failure into the transcript, so without this a run that
                // died before answering leaves the conversation looking like nothing ever happened.
                if (snapshot.lastError) showReplayedRunError(snapshot.lastError)
                if (snapshot.activeRunId && sessionWorkingRef.current && !activeRunIdRef.current && !sendingRef.current) setAttachRunId(snapshot.activeRunId)
            })
            .catch(() => {})
            .finally(() => {
                setHistoryLoading(false)
                setHistoryReadFor(sessionId)
                setSnapshotPendingFor(null)
            })
    }, [active, sessionId, messages.length, setMessages, initialRunId, showReplayedRunError, openOn, setSeededUsage, sessionIdRef, activeRunIdRef, sendingRef])
    // From the first frame a conversation is on screen, not once the effect above has asked for its
    // history: the empty state would flash in between, as if the conversation had nothing in it.
    const historyAwaited = !isReadBack(messages) && (historyLoading || (messages.length === 0 && (sessionPending || (active && !!sessionId && !initialRunId && historyReadFor !== sessionId))))

    useEffect(() => {
        if (sessionId) keepConversation(sessionId, messages)
    }, [sessionId, messages])
    // Drawn and nothing else: an alert read, a voice message found sent or a card to answer waits for the
    // conversation as it stands, which `messages` holds.
    const kept = useMemo(() => (sessionId && !initialRunId ? keptConversation(sessionId) : null), [sessionId, initialRunId])
    const lastKnown = answeredFor === sessionId || isReadBack(messages) ? null : kept
    const shown = useMemo(() => (lastKnown ? [...lastKnown, ...messages] : messages), [lastKnown, messages])

    // Run already in flight when the conversation opens: the kickoff started server-side right
    // after agent creation (see startKickoffAction), or a run a schedule / a trigger / another
    // agent started on its own. Both attach the same way, only the run id is found differently:
    // the kickoff hands it over, the others are resolved from the engine below.
    useEffect(() => {
        if (initialRunId) setAttachRunId(initialRunId)
    }, [initialRunId])

    // A conversation that already reads as working is written again when another run takes it over: when the
    // end of the one before was never told, nothing else says so.
    const [writes, setWrites] = useState(0)
    useSessionRows({
        match: { id: sessionId ?? '' },
        enabled: active && !!sessionId && sessionWorking,
        onUpdate: () => setWrites(count => count + 1),
        onResync: () => setWrites(count => count + 1),
        resyncOnFirstJoin: false,
    })

    useEffect(() => {
        if (!active || !sessionId || !sessionWorking || status !== 'ready') return
        if (snapshotPendingFor === sessionId) return
        return readUntilAnswered(
            () => readBootPartFor('sessionActiveRun', sessionId),
            'chat: read the run the session is working on',
            runId => {
                // The run this chat streamed or followed last: attaching would be reattaching to itself.
                if (runId && runId !== activeRunIdRef.current) setAttachRunId(runId)
            },
        )
    }, [active, sessionId, sessionWorking, status, snapshotPendingFor, activeRunIdRef, writes])

    // Load the persisted messages (retrying while the engine hasn't written the first one yet),
    // then replay the run stream from its start via /api/chat/resume, and read the transcript back
    // once the run is over so nothing the replay got wrong survives it.
    useEffect(() => {
        if (!attachRunId || !active || !sessionId || attachedRunRef.current === attachRunId) return
        attachedRunRef.current = attachRunId
        historyLoadedRef.current = sessionId
        activeRunIdRef.current = attachRunId
        if (proposalsLoadedRef.current !== sessionId) {
            proposalsLoadedRef.current = sessionId
            bestEffort(refreshProposalsRef.current(), 'chat: read the skill proposals')
        }
        const onScreen = messagesRef.current.length > 0
        ;(async () => {
            if (!onScreen) {
                setHistoryLoading(true)
                try {
                    for (let i = 0; i < 5; i++) {
                        const data = await readHistoryOrNothing()
                        if (data.length > 0) {
                            if (mountedRef.current) applyHistory(data)
                            break
                        }
                        await sleep(HISTORY_RETRY_MS)
                    }
                } finally {
                    if (mountedRef.current) setHistoryLoading(false)
                }
                if (!mountedRef.current) return
            }
            // The run id came from a list that may be seconds old, and the history above may already
            // hold the answer: the engine's status decides whether its stream is replayed. The run this
            // conversation was opened on already carries its own failure: a schedule opened from the
            // inbox has no stream left to replay the error through.
            await attachToRun(agentId, attachRunId, {
                askedElsewhere: onScreen,
                stillHere: () => activeRunIdRef.current === attachRunId,
                onRun: run => {
                    if (run?.status === 'error' && run.error && sessionIdRef.current === sessionId) showReplayedRunError(run.error)
                },
            })
        })()
    }, [attachRunId, initialRunId, active, sessionId, agentId, attachToRun, readHistoryOrNothing, applyHistory, showReplayedRunError, messagesRef, mountedRef, sessionIdRef, activeRunIdRef])

    // A routine's check that found nothing new streamed its turn here, then the engine dropped it (RER-1295).
    const routineRuns = useRoutineRuns(sessionId, status === 'submitted' || status === 'streaming' || sessionWorking, { readHistory: readHistoryOrNothing, applyHistory, sendingRef })

    return { historyAwaited, lastKnown, shown, attachRunId, snapshotRun, routineRuns }
}
