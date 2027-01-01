'use client'

import { track } from '@rerun/analytics/client'
import { callVoiceFor, mobileApi, type VoiceCall } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { claimCall, type CallClaim } from '@/lib/voice/active-call'
import { transcribeVoiceRecording } from '@/lib/voice/client'
import { stopReading } from '@/lib/voice/reading'
import { readMicrophone } from '@/lib/voice/microphone'
import { SpeechLine, type SpeechVoice } from '@/lib/voice/speech-player'
import { TurnRecorder } from '@/lib/voice/turn-recorder'
import { WebCallSession, type WebCallProblem } from '@/lib/voice/web-call'

import type { CallViewState } from './call-parts'
import { CallView } from './CallView'
import { useCallNames } from './useCallNames'

type LiveCallProps = {
    agentId: string
    name: string
    callId: string
    messages: UIMessage[]
    busy: boolean
    error: Error | undefined
    send: (message: { text: string }, options: { body: Record<string, unknown> }) => boolean
    stop: () => void
    onScreen: boolean
    onReveal: () => void
    onEnd: () => void
}

async function callHub(path: string, agentId: string, callId: string): Promise<Response | null> {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentId, callId }), keepalive: true }).catch(() => null)
}

// What the bar and the pill show of a call, its problem put in words.
export function useCallViewState(session: WebCallSession, name: string): CallViewState {
    const t = useTranslations('chat.call')
    const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
    const problems: Record<WebCallProblem, string> = { microphoneBlocked: t('microphoneBlocked', { name }), transcriptionFailed: t('transcriptionFailed'), sendFailed: t('sendFailed') }
    return { ...state, problem: state.problem ? problems[state.problem] : null }
}

// A call placed from the chat of a coworker, in the conversation it opened, in the place of the message
// box. It goes on while its conversation is off screen, held by the pill of the shell.
export function LiveCall({ agentId, name, callId, messages, busy, error, send, stop, onScreen, onReveal, onEnd }: LiveCallProps) {
    const locale = useLocale()
    const [captions, setCaptions] = useState(true)
    const links = useRef({ send, stop, onEnd, onReveal })
    useEffect(() => {
        links.current = { send, stop, onEnd, onReveal }
    })
    const expected = useCallNames(agentId)
    const names = useRef(expected)
    useEffect(() => {
        names.current = expected
    }, [expected])
    const claim = useRef<CallClaim | null>(null)
    const shown = useRef({ onScreen, name })
    useEffect(() => {
        shown.current = { onScreen, name }
        claim.current?.update({ onScreen, name })
    }, [onScreen, name])

    const [call] = useState(() => {
        const voice: { current: SpeechVoice } = { current: { voice: null, lang: locale, reason: 'call' } }
        const session = new WebCallSession({
            recorder: events => new TurnRecorder(readMicrophone(), events),
            transcribe: ({ blob, format }, names) => transcribeVoiceRecording(blob, format, { names }),
            line: events => new SpeechLine(voice.current, events),
        })
        return { session, voice }
    })
    const { session } = call

    useEffect(() => {
        let live = true
        const turn: VoiceCall = { id: callId, thinking: 'off', language: locale }
        stopReading()
        const held = claimCall({
            agentId,
            ...shown.current,
            session,
            end: () => {
                session.dispose()
                links.current.onEnd()
            },
            reveal: () => links.current.onReveal(),
        })
        claim.current = held
        void callHub(mobileApi.startCall.path, agentId, callId)
            .then(res => (res?.ok ? (res.json() as Promise<{ token: string | null; speech: boolean }>) : null))
            .catch(() => null)
            .then(started => {
                if (!live) return
                call.voice.current = { voice: started?.speech ? callVoiceFor(locale, null) : null, lang: locale, reason: 'call', token: started?.token ?? null }
                void session.start({ send: text => links.current.send({ text }, { body: { call: turn } }), stop: () => links.current.stop(), names: () => names.current })
            })
        return () => {
            live = false
            held.release()
            claim.current = null
            const summary = session.summary()
            const pickedUp = session.getSnapshot().pickedUpAt !== null
            session.dispose()
            if (pickedUp) track('call_ended', { seconds: summary.seconds, turns: summary.turns, median_reply_ms: summary.medianReplyMs, voice: call.voice.current.voice ? 'hub' : 'browser', foreman: false })
            void callHub(mobileApi.endCall.path, agentId, callId)
        }
    }, [session, call, agentId, callId, locale])

    useEffect(() => {
        session.onStream(messages, busy, error)
    }, [session, messages, busy, error])

    const state = useCallViewState(session, name)

    return (
        <CallView
            agentId={agentId}
            name={name}
            state={state}
            captions={captions}
            actions={{
                onMute: () => session.setMuted(!state.muted),
                onCaptions: () => setCaptions(shown => !shown),
                onInterrupt: () => session.interrupt(),
                onEnd: () => {
                    session.dispose()
                    onEnd()
                },
            }}
        />
    )
}
