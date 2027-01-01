import { useChat } from '@ai-sdk/react'
import { bestEffort, engineMessageIdOf, FOREMAN_KICKOFF_MARKER, keepOlderTurns, REQUEST_ALREADY_ANSWERED, MESSAGE_SEEK_PAGES, QUESTION_ATTEMPTS, QUESTION_QUICK_ATTEMPTS, questionRetryMs, sleep, STREAM_DROPPED, withConversationReactions, messageText, turnOpenerId, turnsToCover, withOlderPage, withoutLastTurn, withoutSpending, writtenBefore, type UsageSeed } from '@rerun/contracts'
import type { FileUIPart } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'

import type { Caller } from '@/api/client'
import { useAuth } from '@/auth/AuthProvider'
import { BackgroundGrace } from '@/chat/background-grace'
import type { ChatEndpoints } from '@/chat/endpoints'
import { createChatTransport } from '@/chat/transport'
import { useCreditsOpen } from '@/data/useCreditsOpen'
import { loadTranscript, loadTranscriptPage, readTranscript, sameTranscript } from '@/data/local-cache'

export type HistoryState = 'loading' | 'ready' | 'error'

// Let go of the stream this long before iOS takes its time back, while the app can still run.
const GRACE_MARGIN_S = 5

// A page of older turns that could not be read is asked again only after this long, at the next scroll.
const OLDER_RETRY_MS = 5_000

// A reply the network cut is followed again this many times, each wait twice the last (1, 2, 4, 8 s), before
// the conversation says the connection is lost (RER-1648).
const DROP_RECOVERY_ATTEMPTS = 5
const DROP_RECOVERY_FIRST_WAIT_MS = 1_000
const CONNECTION_LOST = new Error(STREAM_DROPPED)

// One conversation with a coworker or the Foreman, streamed from the engine through the hub.
// `initialSessionId` is null for a new conversation, which the first send creates; the page keeps its
// chat across that birth instead of starting over.
// `onRefused` gets back a message the engine turned down because a run still held the conversation,
// so it can wait for that run rather than vanish. `onRunStarted` names the run a send started.
// `knownUpdatedAt`: the version of the conversation in the list the app holds. A transcript kept at
// that same version is the hub's own: the conversation opens on it ready to act on.
// Another version named while the conversation is on screen is a turn from elsewhere (the web, a teammate):
// its transcript is read again, and its run followed.
// `onScreen`: false while another screen covers the conversation (a thread pushed on its General, a
// sheet), which reads its transcript again only once it is back on screen, when the app left meanwhile
// or the list names another version than the one read.
// A conversation read a page at a time (`endpoints.page`) holds its last turns and reads the older ones
// with `loadOlder`; `seekId`, a message a link opened it on, is read back to.
// `keepStreamInBackground`: a call goes on with the screen locked and keeps the app running itself, so
// its stream is never let go on the way out.
export function useCoworkerChat({ endpoints, initialSessionId, knownUpdatedAt = null, onScreen = true, seekId, keepStreamInBackground = false, onSessionCreated, onRefused, onRunStarted }: { endpoints: ChatEndpoints; initialSessionId: string | null; knownUpdatedAt?: string | null; onScreen?: boolean; seekId?: string; keepStreamInBackground?: boolean; onSessionCreated?: (sessionId: string) => void; onRefused?: (text: string, behindRunId: string | null) => void; onRunStarted?: (runId: string) => void }) {
    const { session, me } = useAuth()
    const callerRef = useRef<Caller | null>(null)
    const sessionRef = useRef(initialSessionId)
    const runRef = useRef<string | null>(null)
    const createdRef = useRef(onSessionCreated)
    const refusedRef = useRef(onRefused)
    const runStartedRef = useRef(onRunStarted)
    const onRunRef = useRef((runId: string) => runStartedRef.current?.(runId))
    const lastSentRef = useRef<string | null>(null)
    const resumeOntoRef = useRef<string | null>(null)
    const reconnectFailedRef = useRef(false)
    const streamDroppedRef = useRef(false)
    const [sessionId, setSessionId] = useState(initialSessionId)
    // The transcript kept from the last visit opens the conversation at once; the hub's answer
    // replaces it behind, the way a messaging app opens a thread.
    const [cached] = useState(() => (initialSessionId && me ? readTranscript(me.workspace.id, initialSessionId) : null))
    const [history, setHistory] = useState<HistoryState>(initialSessionId && !cached ? 'loading' : 'ready')
    // The version of the conversation the transcript on screen was last read at.
    const readAtRef = useRef(cached?.updatedAt ?? null)
    // False while what is on screen is only the kept transcript: nothing that acts on the run's
    // current state (a question to answer, quick replies) is offered on it, unless it was kept at the
    // version the list of conversations names.
    const [read, setRead] = useState(!initialSessionId)
    const fresh = read || (!!cached?.updatedAt && cached.updatedAt === knownUpdatedAt)
    const [pageId] = useState(() => initialSessionId ?? `new-${endpoints.agentId}-${Date.now()}`)
    // The first read is over, answered or not, and the run it found holding the conversation has ended.
    const [opened, setOpened] = useState(!initialSessionId)
    // Older turns are left to read above what the phone holds. Unknown for a transcript an older app
    // kept: a read above it says.
    const [olderLeft, setOlderLeft] = useState(() => !!endpoints.page && !!cached && cached.olderLeft !== false)
    const [loadingOlder, setLoadingOlder] = useState(false)
    const olderFailedAt = useRef(0)
    // When the run on screen began, for the timer under the last message.
    const [runStartedAt, setRunStartedAt] = useState(() => Date.now())
    // The error the newest run stopped on before this screen followed it: the engine keeps it on the
    // run, not in the transcript. Shown until the next send, as the web replays it.
    const [replayedError, setReplayedError] = useState<string | null>(null)
    // The usage of the conversation as the hub read it with the transcript on screen: the context
    // gauge reads it until a turn streams. It moves only with that transcript, so a turn is never
    // counted both by it and by the message it streamed.
    const [usageSeed, setUsageSeed] = useState<UsageSeed | null>(null)
    // Every attempt to follow a reply the network cut failed: the error card says the connection is lost.
    const [connectionLost, setConnectionLost] = useState(false)

    useEffect(() => {
        callerRef.current = session && me ? { accessToken: session.access_token, workspaceId: me.workspace.id } : null
        createdRef.current = onSessionCreated
        refusedRef.current = onRefused
        runStartedRef.current = onRunStarted
    }, [session, me, onSessionCreated, onRefused, onRunStarted])

    const onSessionRef = useRef((id: string) => {
        if (sessionRef.current === id) return
        sessionRef.current = id
        setSessionId(id)
        createdRef.current?.(id)
    })
    // The refs go to the transport untouched: it reads them when a send leaves, never while rendering.
    // eslint-disable-next-line react-hooks/refs
    const [transport] = useState(() => createChatTransport({ endpoints, sessionRef, runRef, callerRef, onSessionRef, onRunRef, resumeOntoRef, reconnectFailedRef, streamDroppedRef }))

    const chat = useChat({ id: pageId, transport, messages: cached?.messages, experimental_throttle: 80 })
    const { setMessages, resumeStream, status, stop: dropStream, clearError } = chat
    const shownRef = useRef(chat.messages)
    const statusRef = useRef(status)
    // The message the running stream writes: once it has written, the last one on screen is its own.
    const streamedRef = useRef<string | null>(null)
    useEffect(() => {
        shownRef.current = chat.messages
        statusRef.current = status
        if (status === 'submitted') streamedRef.current = null
        if (status !== 'streaming') return
        const last = chat.messages.at(-1)
        streamedRef.current = last?.role === 'assistant' ? last.id : null
    }, [chat.messages, status])

    // Set when the run followed on return, or waited for, is no longer the one holding the conversation: the
    // read once the conversation is no longer busy then picks the newer one up.
    const newerRunRef = useRef(false)
    // The read on its way: a version the list names meanwhile is judged against what it brings.
    const readingRef = useRef<Promise<unknown> | null>(null)
    // The runs started elsewhere whose question is not stored yet: the conversation is busy until they are followed.
    const [awaitedQuestions, setAwaitedQuestions] = useState(0)
    // Bumped to give that wait up: a stop, the way out to the background, the page closed.
    const questionTicket = useRef(0)
    useEffect(
        () => () => {
            questionTicket.current++
        },
        []
    )

    // The transcript the engine kept is the one to show: it carries what a stream may have dropped.
    // `elsewhere`: read because the list named another version. The run this chat wrote or followed last may
    // still be named a moment after its stream ended: it is not followed twice.
    const refresh = useCallback(
        async ({ resume, elsewhere = false }: { resume: boolean; elsewhere?: boolean }) => {
            const caller = callerRef.current
            const id = sessionRef.current
            if (!caller || !id) return
            const readPage = endpoints.page
            const load = () => (readPage ? loadTranscriptPage(caller.workspaceId, id, query => readPage(caller, id, query), turnsToCover(shownRef.current)) : loadTranscript(caller.workspaceId, id, etag => endpoints.messages(caller, id, etag)))
            type Transcript = Awaited<ReturnType<typeof load>>
            const taken = (transcript: Transcript) => {
                readAtRef.current = transcript.updatedAt
                if (readPage && transcript.replaced) setOlderLeft(transcript.olderLeft === true)
            }
            // The hub's copy is set unless it is the very one on screen: a regenerate or a send that
            // failed since left the screen on something else, even when the hub's copy did not move.
            // The older turns read by scrolling stay above what the read brought.
            const show = (transcript: Transcript) => {
                const held = readPage ? keepOlderTurns(shownRef.current, transcript.messages) : transcript.messages
                const messages = transcript.reactions ? withConversationReactions(held, transcript.reactions) : held
                if (messages !== shownRef.current && !sameTranscript(messages, shownRef.current)) setMessages(messages)
                if (transcript.usage !== undefined) setUsageSeed(transcript.usage)
                return messages
            }
            const streaming = () => statusRef.current === 'submitted' || statusRef.current === 'streaming'

            // The running run is looked up while the transcript loads; the stream is only picked up
            // once the transcript is in place, since it goes on from the messages already there.
            const reading = Promise.all([load(), resume ? endpoints.activeRun(caller, id).catch(() => null) : null])
            readingRef.current = reading
            const [transcript, run] = await reading
            const runId = run?.runId ?? null
            taken(transcript)
            setHistory('ready')
            setRead(true)
            setConnectionLost(false)
            // A send left while the read was on its way: the hub's copy predates it, and the stream
            // on screen is already the one to follow. The end of that run reads the transcript again.
            if (streaming()) return
            if (resume) setReplayedError(run && !runId ? (run.lastError ?? null) : null)
            const messages = show(transcript)
            if (!runId || (elsewhere && runId === runRef.current)) return
            runRef.current = runId
            setRunStartedAt(Date.now())
            const askedIn = (transcript: typeof messages) => transcript.at(-1)?.role === 'user' && !writtenBefore(transcript.at(-1), run?.startedAt)
            if (messages.length === 0 || askedIn(messages)) return resumeStream()

            // The transcript ends on the turn before, or on a message a failed turn left unanswered: replayed now,
            // the reply would show without its question.
            const ticket = ++questionTicket.current
            const givenUp = () => questionTicket.current !== ticket || streaming()
            setAwaitedQuestions(count => count + 1)
            // Said before the transcript is read again: a question missing from it will not come.
            let underWay = run?.underWay === true
            try {
                for (let attempt = 0; attempt < QUESTION_ATTEMPTS; attempt++) {
                    const quick = attempt < QUESTION_QUICK_ATTEMPTS
                    await sleep(questionRetryMs(attempt))
                    if (givenUp()) return
                    const [again, now] = await Promise.all([load().catch(() => null), quick ? null : endpoints.activeRun(caller, id).catch(() => null)])
                    if (givenUp()) return
                    if (again) {
                        taken(again)
                        if (askedIn(show(again))) break
                    }
                    if (now && now.runId !== runId) {
                        newerRunRef.current = now.runId !== null
                        setReplayedError(now.lastError ?? null)
                        return
                    }
                    if (again && underWay) break
                    underWay ||= now?.underWay === true
                }
                await resumeStream()
            } finally {
                setAwaitedQuestions(count => count - 1)
            }
        },
        [endpoints, setMessages, resumeStream]
    )

    // The turns before the first message the phone holds, above it, as the person scrolls up to them.
    const loadingOlderRef = useRef(false)
    const loadOlder = useCallback(async () => {
        const caller = callerRef.current
        const id = sessionRef.current
        const first = shownRef.current[0]?.id
        const readPage = endpoints.page
        if (!readPage || !caller || !id || !olderLeft || loadingOlderRef.current || !first || !engineMessageIdOf(first)) return
        if (Date.now() - olderFailedAt.current < OLDER_RETRY_MS) return
        loadingOlderRef.current = true
        setLoadingOlder(true)
        try {
            const page = await readPage(caller, id, { before: first })
            if (sessionRef.current !== id) return
            setMessages(live => (page.reactions ? withConversationReactions(withOlderPage(live, page), page.reactions) : withOlderPage(live, page)))
            setOlderLeft(page.olderCursor !== null)
        } catch {
            olderFailedAt.current = Date.now()
        } finally {
            loadingOlderRef.current = false
            setLoadingOlder(false)
        }
    }, [endpoints, olderLeft, setMessages])

    const seeking = useRef<{ id: string | undefined; pages: number }>({ id: undefined, pages: 0 })
    useEffect(() => {
        if (!seekId || !engineMessageIdOf(seekId) || !olderLeft || loadingOlder) return
        if (chat.messages.some(message => message.id === seekId)) return
        if (seeking.current.id !== seekId) seeking.current = { id: seekId, pages: 0 }
        if (seeking.current.pages >= MESSAGE_SEEK_PAGES) return
        seeking.current.pages++
        void loadOlder()
    }, [seekId, olderLeft, loadingOlder, chat.messages, loadOlder])

    // A kept transcript stays on screen when the hub cannot be reached: the error is only for a
    // conversation with nothing to show.
    const failToLoad = useCallback(() => setHistory(current => (current === 'loading' ? 'error' : current)), [])

    useEffect(() => {
        if (!initialSessionId || !me) return
        refresh({ resume: true })
            .catch(failToLoad)
            .finally(() => setOpened(true))
        // Read once per conversation opened; the caller only has to be there.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialSessionId, Boolean(me)])

    // The stream was let go when the app left with a run on screen: the run goes on in the engine and
    // is picked up again on return, so the conversation stays busy in between.
    const [away, setAway] = useState(false)
    const awayRef = useRef(false)
    // A reply the network cut is being followed again: its attempts that fail are not the conversation's errors.
    const [recovering, setRecovering] = useState(false)
    // A send was refused because a run still holds the conversation: busy until that run is followed
    // again or known to be over, or what waits in line would leave straight back into it (RER-1768).
    const [rejoining, setRejoining] = useState(false)
    const busy = status === 'streaming' || status === 'submitted' || away || recovering || rejoining || awaitedQuestions > 0
    const busyRef = useRef(busy)
    useEffect(() => {
        busyRef.current = busy
    }, [busy])
    // Back from the background, only the conversation on screen reads again at once; a covered one
    // does when it is shown. So does one whose conversation moved while it was covered: nothing else reads it.
    const onScreenRef = useRef(onScreen)
    const staleRef = useRef(false)

    const comeBack = useCallback(() => {
        awayRef.current = false
        setAway(false)
    }, [])

    // Set when the return already read the transcript of the run that ended: the end of busy reads nothing more.
    const readOnReturnRef = useRef(false)

    // Back with the run's id in hand, its stream is picked up without waiting for the transcript while the
    // run still runs: the replay lands on the message left on screen, and the transcript is read once it ends.
    // A run that ended while the app slept is not replayed: the engine keeps its stream a few minutes, and
    // the replay wrote the whole answer out again (RER-1609): its transcript is read instead.
    const rejoin = useCallback(async () => {
        const caller = callerRef.current
        const id = sessionRef.current
        const followed = runRef.current
        if (!caller || !id || !followed) return refresh({ resume: true })
        const run = await endpoints.activeRun(caller, id).catch(() => null)
        if (run && run.runId !== followed) {
            if (run.runId) {
                newerRunRef.current = true
                return
            }
            // A run that failed while the app slept leaves its error to show.
            setReplayedError(run.lastError ?? null)
            // Busy until the whole answer is in: the message cut where the stream was let go would
            // otherwise show as finished.
            await refresh({ resume: false })
            readOnReturnRef.current = true
            return
        }
        resumeOntoRef.current = streamedRef.current
        await resumeStream()
        // The hub could not be reached at all: the error it left is not the conversation's, and the
        // transcript read is the one that stays quiet until the network is back.
        if (!reconnectFailedRef.current) return
        clearError()
        newerRunRef.current = false
        await refresh({ resume: true })
    }, [endpoints, refresh, resumeStream, clearError])

    // A stream left open in the background dies of an iOS timeout on return, shown as an error over
    // a transcript that is fine. So the app drops it on its way out, without stopping the run. A
    // conversation not born yet keeps its stream: its id only comes with the response.
    const letGo = useCallback(() => {
        awayRef.current = true
        setAway(true)
        questionTicket.current++
        dropStream().catch(() => {})
    }, [dropStream])

    // A reply the network cut while it was on screen: the run goes on in the engine, so it is followed
    // again, as on the way back from the background, rather than shown as the socket's own error. Only
    // once every attempt failed does the conversation say the connection is lost; its Try again, and the
    // way back from the background, follow the run again instead of sending the message a second time.
    // `away` stays the background's: a stream let go on the way out ends the attempt, and the return follows the run.
    const recoveringRef = useRef(false)
    const recoverDroppedStream = useCallback(async () => {
        if (recoveringRef.current) return
        recoveringRef.current = true
        setRecovering(true)
        setConnectionLost(false)
        try {
            for (let attempt = 0; attempt < DROP_RECOVERY_ATTEMPTS; attempt++) {
                if (attempt > 0) await sleep(DROP_RECOVERY_FIRST_WAIT_MS * 2 ** (attempt - 1))
                streamDroppedRef.current = false
                reconnectFailedRef.current = false
                clearError()
                const recovered = await rejoin().then(
                    () => !reconnectFailedRef.current && !streamDroppedRef.current,
                    () => false
                )
                if (recovered) return
            }
            clearError()
            setConnectionLost(true)
        } finally {
            recoveringRef.current = false
            setRecovering(false)
        }
    }, [rejoin, clearError])

    // iOS grants about thirty seconds once the app leaves the screen: the stream stays open through
    // them, so a quick look elsewhere comes back to a conversation that never stopped.
    const graceRef = useRef<ReturnType<typeof setTimeout> | 'asking' | null>(null)
    const endGrace = useCallback(() => {
        if (graceRef.current && graceRef.current !== 'asking') clearTimeout(graceRef.current)
        graceRef.current = null
        return BackgroundGrace?.end().catch(() => false) ?? Promise.resolve(false)
    }, [])
    useEffect(
        () => () => {
            if (graceRef.current) endGrace()
        },
        [endGrace]
    )
    useEffect(() => {
        const holdStream = async () => {
            graceRef.current = 'asking'
            const seconds = await BackgroundGrace!.begin().catch(() => 0)
            if (graceRef.current !== 'asking') {
                BackgroundGrace!.end().catch(() => {})
                return
            }
            if (seconds <= GRACE_MARGIN_S) {
                graceRef.current = null
                letGo()
                BackgroundGrace!.end().catch(() => {})
                return
            }
            graceRef.current = setTimeout(
                () => {
                    graceRef.current = null
                    if (busyRef.current) letGo()
                    BackgroundGrace!.end().catch(() => {})
                },
                (seconds - GRACE_MARGIN_S) * 1000
            )
        }
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'background' && keepStreamInBackground) return
            if (state === 'background' && busyRef.current && !awayRef.current && !graceRef.current && sessionRef.current) {
                if (BackgroundGrace) holdStream()
                else letGo()
                return
            }
            if (state !== 'active') return
            if (graceRef.current) {
                // Kept is false when iOS took its time back first: the app slept and the stream with it.
                endGrace().then(kept => {
                    // The reply the network cut is already being followed again.
                    if (recoveringRef.current) return
                    const broken = statusRef.current === 'error'
                    if (kept && !broken) return
                    if (!busyRef.current && !broken) return void refresh({ resume: true }).catch(() => {})
                    clearError()
                    letGo()
                    rejoin().catch(() => {}).finally(comeBack)
                })
                return
            }
            // The run is followed again already: what the background let go meanwhile is the attempts' own.
            if (recoveringRef.current) return void comeBack()
            if (connectionLost) {
                comeBack()
                return void recoverDroppedStream()
            }
            if (awayRef.current) {
                // Settles once there is nothing left to follow: no run, or the stream it picked up
                // has ended. Before that, the status below takes over.
                rejoin().catch(() => {}).finally(comeBack)
                return
            }
            if (busyRef.current) return
            if (onScreenRef.current) refresh({ resume: true }).catch(() => {})
            else staleRef.current = true
        })
        return () => subscription.remove()
    }, [refresh, rejoin, letGo, endGrace, clearError, comeBack, keepStreamInBackground, connectionLost, recoverDroppedStream])

    useEffect(() => {
        onScreenRef.current = onScreen
        if (!onScreen) return
        if (staleRef.current) {
            staleRef.current = false
            refresh({ resume: true }).catch(() => {})
            return
        }
        let left = false
        const catchUp = async () => {
            await readingRef.current?.catch(() => {})
            // The end of a run this chat follows reads the transcript itself.
            const moved = !busyRef.current && !!knownUpdatedAt && !!readAtRef.current && knownUpdatedAt !== readAtRef.current
            if (!left && moved) await refresh({ resume: true, elsewhere: true })
        }
        bestEffort(catchUp(), 'mobile.chat.catch-up')
        return () => {
            left = true
        }
    }, [onScreen, knownUpdatedAt, refresh])

    // The stream picked up again speaks for itself: busy follows the status from here.
    useEffect(() => {
        if (awayRef.current && status !== 'ready') comeBack()
    }, [status, comeBack])

    // Once a stream ends, the stored transcript replaces it: same text, plus the ids and outputs the
    // engine settled on.
    const wasBusy = useRef(false)
    // A stop reads it once the hub has answered: the engine only writes the stopped turn by then.
    const stoppingRef = useRef(false)
    useEffect(() => {
        if (wasBusy.current && !busy && !stoppingRef.current) {
            const resume = newerRunRef.current
            newerRunRef.current = false
            if (readOnReturnRef.current) readOnReturnRef.current = false
            else refresh({ resume }).catch(() => {})
        }
        wasBusy.current = busy
    }, [busy, refresh])

    // Someone else's message is running in this conversation: follow it rather than show an error.
    const { error } = chat
    useEffect(() => {
        if (!error || !streamDroppedRef.current || !sessionRef.current) return
        void recoverDroppedStream()
    }, [error, recoverDroppedStream])

    const rejoiningRef = useRef(false)
    const rejoinRefusingRun = useCallback(async () => {
        if (rejoiningRef.current) return
        rejoiningRef.current = true
        setRejoining(true)
        clearError()
        try {
            await refresh({ resume: true })
        } catch {
            // The run already ended: the conversation is free, which `rejoining` going down says.
        } finally {
            rejoiningRef.current = false
            setRejoining(false)
        }
    }, [clearError, refresh])

    useEffect(() => {
        if (!error || !error.message.includes('run_in_flight')) return
        const text = lastSentRef.current
        lastSentRef.current = null
        if (text) refusedRef.current?.(text, runRef.current)
        void rejoinRefusingRun()
    }, [error, rejoinRefusingRun])

    // The card this answer named was answered from the web, the island, a push or by a teammate while
    // the app still showed it: nothing was sent. The answer just put on screen goes first, so a read that
    // fails never shows it as sent; the conversation read again shows that answer and what followed (RER-1510).
    const { setMessages: setChatMessages } = chat
    useEffect(() => {
        if (!error || !error.message.includes(REQUEST_ALREADY_ANSWERED)) return
        lastSentRef.current = null
        clearError()
        setChatMessages(withoutLastTurn)
        refresh({ resume: true }).catch(() => {})
    }, [error, clearError, setChatMessages, refresh])

    // Signed on the way out, as the web signs it: the avatar shows on the bubble before the
    // transcript comes back with the author the engine stored.
    const authorId = me?.user.id
    const send = useCallback(
        (text: string, files?: FileUIPart[], options?: { queued?: boolean; replaceFrom?: string; answering?: string }) => {
            setRunStartedAt(Date.now())
            setReplayedError(null)
            setConnectionLost(false)
            streamDroppedRef.current = false
            lastSentRef.current = text
            const body = { ...(options?.queued && { queued: true }), ...(options?.replaceFrom && { replaceFrom: options.replaceFrom }), ...(options?.answering && { answering: options.answering }) }
            return chat.sendMessage({ text, files, metadata: authorId ? { authorId } : undefined }, Object.keys(body).length > 0 ? { body } : undefined)
        },
        [chat, authorId]
    )

    // False when the hub could not stop the run: it goes on on the machine, so the conversation follows
    // it again rather than reading as stopped while it spends.
    const stop = useCallback(async (): Promise<boolean> => {
        const caller = callerRef.current
        const id = sessionRef.current
        if (!caller || !id) {
            chat.stop()
            return true
        }
        stoppingRef.current = true
        questionTicket.current++
        chat.stop()
        try {
            await endpoints.stop(caller, id, runRef.current)
            bestEffort(refresh({ resume: false }), 'mobile.chat.refresh-after-stop')
            return true
        } catch {
            refresh({ resume: true }).catch(() => {})
            return false
        } finally {
            stoppingRef.current = false
        }
    }, [chat, endpoints, refresh])

    // Sends the last message again, as the web's Try again does: from the user message that opens the
    // turn, since a turn read back from the hub is one message per step. `replaceFrom` names the message
    // of the user it replaces in the engine, with everything after it.
    const regenerate = useCallback(
        (options?: { replaceFrom?: string }) => {
            setRunStartedAt(Date.now())
            setReplayedError(null)
            setConnectionLost(false)
            streamDroppedRef.current = false
            return chat.regenerate(options?.replaceFrom ? { body: { replaceFrom: options.replaceFrom } } : { messageId: turnOpenerId(chat.messages) })
        },
        [chat]
    )

    // The error card's Try again: a lost connection follows the run again, anything else sends the turn again.
    const retryError = connectionLost ? recoverDroppedStream : regenerate

    // The run holding the conversation, as last named by the hub: what a queued message waits behind.
    const activeRunId = useCallback(() => runRef.current, [])

    // What the app sent for the Chief of Staff to speak first is not theirs to read.
    const credits = useCreditsOpen()
    const messages = useMemo(() => {
        const read = chat.messages.filter(message => message.role !== 'user' || messageText(message).trim() !== FOREMAN_KICKOFF_MARKER)
        return credits ? read : withoutSpending(read)
    }, [chat.messages, credits])

    return { messages, usageSeed, olderLeft, loadingOlder, loadOlder, setMessages, clearError, status, runStartedAt, activeRunId, regenerate, retryError, error: recovering ? undefined : connectionLost ? CONNECTION_LOST : error && !error.message.includes('run_in_flight') && !error.message.includes(REQUEST_ALREADY_ANSWERED) ? error : undefined, replayedError, busy, sessionId, history, fresh, opened, send, stop, reread: () => refresh({ resume: true }).catch(() => {}), retry: () => refresh({ resume: true }).catch(() => setHistory('error')) }
}
