'use client'

import { sleep } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type RefObject } from 'react'

import { historyCovers } from '@/lib/chat/transcript-reconcile'

// How many times a dropped stream is chased before the run is called dead.
const RECONNECT_ATTEMPTS = 5

type RunStatus = { status: string; error?: string | null }
type MessageLike = Parameters<typeof historyCovers>[0][number]

// What one reconnection works on, captured when the stream drops: the conversation can change under
// a chase that takes a minute, and it has to finish on the one it started with.
export type RunReconnectTarget = {
    runId: string
    getRun: () => Promise<RunStatus | null>
    fetchMessages: () => Promise<unknown[]>
    onSettled: (outcome: { errored: boolean; errorText: string | null }) => Promise<void> | void
}

type RunReconnectOptions = {
    error: Error | undefined
    // Set by the chat's own onFinish when a stream closed normally.
    completedRef: RefObject<boolean>
    // Null when there is no run to chase: the error is then a plain failure, shown as it is.
    start: () => RunReconnectTarget | null
    resumeStream: () => Promise<void>
    // What the chat shows: the transcript read once the chase is over only replaces it when it holds
    // all of it, the reply included (the engine writes a reply once its run is over).
    messages: readonly MessageLike[]
    setMessages: (messages: never[]) => void
    clearError: () => void
}

// When a long run's HTTP stream is severed mid-flight (the engine keeps running and persists the
// result), don't surface a dead "network error": re-attach to the still-running run, whose replay
// takes the place of the reply on screen in a message of its own. If the run already finished (no
// live stream to resume), fall back to reloading the persisted messages.
export function useRunReconnect({ error, completedRef, start, resumeStream, messages, setMessages, clearError }: RunReconnectOptions): boolean {
    const t = useTranslations('chat.agentChat')
    const [reconnecting, setReconnecting] = useState(false)
    const reconnectingRef = useRef(false)
    const mountedRef = useRef(true)
    const startRef = useRef(start)
    const messagesRef = useRef(messages)
    useEffect(() => {
        startRef.current = start
        messagesRef.current = messages
    })

    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    useEffect(() => {
        if (!error || reconnectingRef.current) return
        const target = startRef.current()
        if (!target) return
        reconnectingRef.current = true
        setReconnecting(true)
        completedRef.current = false
        const failureMessage = error.message
        ;(async () => {
            let errored = false
            let errorText: string | null = null
            try {
                // Bounded on purpose: a run whose provider wedged answers "running" forever, and an
                // unbounded loop kept the conversation spinning with no way out.
                for (let attempt = 0; attempt < RECONNECT_ATTEMPTS && mountedRef.current; attempt++) {
                    await resumeStream().catch(() => {})
                    if (!mountedRef.current || completedRef.current) break
                    let finished = false
                    // Only the last attempt may call the run dead, and only if it read it still running.
                    let seenRunning = false
                    for (let i = 0; i < 3 && mountedRef.current; i++) {
                        const run = await target.getRun().catch(() => null)
                        if (completedRef.current) {
                            finished = true
                            break
                        }
                        // A read that failed says nothing of the run: on the network that just cut the
                        // stream, it is the read that broke, and calling the run over would put back a
                        // transcript that does not hold its reply yet (RER-813).
                        if (run && run.status !== 'running') {
                            finished = true
                            errored = run.status === 'error'
                            // A genuine terminal failure (e.g. missing API key): surface
                            // the engine's authoritative error instead of silently
                            // reconnecting. Only `status === 'running'` is a recoverable drop.
                            if (errored) errorText = run.error ?? failureMessage
                            break
                        }
                        if (run) seenRunning = true
                        await sleep(1000)
                    }
                    if (finished) break
                    if (attempt === RECONNECT_ATTEMPTS - 1 && seenRunning) {
                        errored = true
                        errorText = t('runStoppedResponding')
                    }
                }
                if (!mountedRef.current) return
                if (!completedRef.current) {
                    const data = await target.fetchMessages().catch(() => [])
                    if (data.length > 0 && historyCovers(messagesRef.current, data as MessageLike[])) setMessages(data as never[])
                }
                await target.onSettled({ errored, errorText })
                setReconnecting(false)
                clearError()
            } finally {
                reconnectingRef.current = false
            }
        })()
    }, [error, completedRef, setMessages, clearError, resumeStream, t])

    return reconnecting
}
