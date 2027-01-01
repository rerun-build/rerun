import { callVoiceFor, findPendingHitl, FOREMAN_AGENT_ID, type CallVoice } from '@rerun/contracts'
import { getLocales } from 'expo-localization'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { endCall, speechSource, startCall, type StartedCall } from '@/api/call'
import { stopReading } from '@/call/read-aloud'
import type { Caller } from '@/api/client'
import { useAuth } from '@/auth/AuthProvider'
import { coworkerEndpoints, foremanEndpoints } from '@/chat/endpoints'
import { useCoworkerChat } from '@/chat/useCoworkerChat'
import { track } from '@/lib/analytics'

import { readCallPrefs } from './call-prefs'
import { endCallPresence, showCallPresence, startCallAudio, stopCallAudio } from './call-presence'
import { CallSession } from './session'
import { useCallNames } from './useCallNames'

// The tag the recognizer hears the app's language in: the phone's own variant of it when it has one
// ("fr-CA" for a phone in Quebec), else the language alone.
function recognitionTag(locale: string): string {
    const base = locale.split('-')[0]!.toLowerCase()
    return getLocales().find(each => each.languageCode?.toLowerCase() === base)?.languageTag ?? locale
}

function newCallId(): string {
    return `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

// A call with a coworker or the Chief of Staff, in the conversation `sessionId` names, else in one of its
// own that the pick-up opens.
// Every message of the call names it, so the engine keeps the coworker's CLI open between turns.
// Run by `CallHost`, at the root of the app: the phone's call screen and the car only show it.
export function useCall(agentId: string, name: string, sessionId: string | null) {
    const { me, session: signedIn } = useAuth()
    const locale = useLocale()
    const t = useTranslations('mobileChat.call')
    const [callId] = useState(newCallId)
    const foreman = agentId === FOREMAN_AGENT_ID
    const caller: Caller | null = signedIn && me ? { accessToken: signedIn.access_token, workspaceId: me.workspace.id } : null
    const [voice] = useState<CallVoice | null>(() => callVoiceFor(locale, readCallPrefs().voices[locale]))
    // Undefined while the hub is asked, null when it could not be: the phone's own voice then.
    const [started, setStarted] = useState<StartedCall | null | undefined>(undefined)
    const [session] = useState(() => new CallSession({ lang: recognitionTag(locale), hanging: new Set(t('hangingWords').split(',').map(word => word.trim().toLowerCase()).filter(Boolean)), acks: [t('ack1'), t('ack2'), t('ack3'), t('ack4')] }))
    const [endpoints] = useState(() => {
        const base = foreman ? foremanEndpoints(() => true) : coworkerEndpoints(agentId)
        // `queued`: a sentence sent right after an early answer was dropped waits for the conversation to be free.
        return { ...base, sendBody: (current: string | null, text: string) => ({ ...base.sendBody(current, text), queued: true, call: { id: callId, thinking: 'off' as const, language: locale } }) }
    })
    const chat = useCoworkerChat({ endpoints, initialSessionId: sessionId, keepStreamInBackground: true, onRefused: () => session.refused() })
    const names = useCallNames(agentId)
    const hubVoice = started?.speech && voice ? voice : null

    useEffect(() => {
        session.connect({
            send: text => void chat.send(text),
            stop: () => void chat.stop(),
            speech: (text, previous) => (caller && started && hubVoice ? speechSource(caller, started, hubVoice, locale, text, previous, 'call') : null),
            names,
        })
    })

    // Read once the call is over, to hang up on the hub with the account that called.
    const endRef = useRef({ caller, hubVoice })
    useEffect(() => {
        endRef.current = { caller, hubVoice }
    })

    useEffect(() => {
        let live = true
        const who = endRef.current.caller
        stopReading()
        startCallAudio()
        const asked = who
            ? startCall(who, agentId, callId).catch(error => {
                  console.warn('[call] not started on the hub, the phone speaks', error)
                  return null
              })
            : Promise.resolve(null)
        void asked.then(answer => {
            if (!live) return
            setStarted(answer)
        })
        return () => {
            live = false
            stopCallAudio()
            endCallPresence()
            const summary = session.summary()
            const pickedUp = session.getSnapshot().pickedUpAt !== null
            session.dispose()
            const { caller: last, hubVoice: spoke } = endRef.current
            if (pickedUp) track('call_ended', { seconds: summary.seconds, turns: summary.turns, median_reply_ms: summary.medianReplyMs, mic_failures: summary.micFailures, voice: spoke ? 'hub' : 'phone', foreman })
            if (last) endCall(last, agentId, callId).catch(error => console.warn('[call] hang-up not sent', error))
        }
    }, [session, agentId, callId, foreman])

    // A card the coworker stopped on, once its answer is over: the coworker says it out loud, the phone answers it.
    const waitingOnPhone = chat.opened && !chat.busy && findPendingHitl(chat.messages) !== null

    // The call starts once the hub said how it speaks, so the first words already have their voice, and
    // once the conversation it goes on in is read and free: the pick-up is its next turn, which a card
    // left waiting there would take for its answer.
    const ready = started !== undefined && chat.opened && !chat.busy && !waitingOnPhone
    useEffect(() => {
        if (ready) void session.start()
    }, [session, ready])

    useEffect(() => {
        session.onStream(chat.messages, chat.busy, chat.error)
    }, [session, chat.messages, chat.busy, chat.error])

    const state = useSyncExternalStore(session.subscribe, session.getSnapshot)

    // Once picked up, the call shows outside the app too, with its End button.
    const [presence] = useState(() => ({ name, text: t('call'), endLabel: t('end') }))
    useEffect(() => {
        if (state.pickedUpAt !== null) showCallPresence({ ...presence, since: state.pickedUpAt, channel: presence.text })
    }, [state.pickedUpAt, presence])
    return { session, waitingOnPhone }
}
