import { callVoiceFor, replyText, speakablePieces, spokenText, takeSentences, type CallVoice } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { setAudioModeAsync, type AudioSource } from 'expo-audio'
import { useSyncExternalStore } from 'react'

import { speechSource } from '@/api/call'
import type { Caller } from '@/api/client'

import { readCallPrefs } from './call-prefs'
import { Speaker, type Line } from './speaker'

const NO_CALL_TOKEN = { token: null, speech: true }

type Reading = { messageId: string; speaker: Speaker; line: Line }

// The reply read out loud from the menu of its bubble, one on the whole phone.
let reading: Reading | null = null
// Learnt once: a hub without a voice answers 501, and every reading after it takes the phone's own.
let hubSpeaks: boolean | null = null
const listeners = new Set<() => void>()

function changed(): void {
    listeners.forEach(listener => listener())
}

const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export function useReadingMessageId(): string | null {
    return useSyncExternalStore(subscribe, () => reading?.messageId ?? null)
}

export function stopReading(): void {
    const current = reading
    if (!current) return
    reading = null
    current.line.close()
    current.speaker.dispose()
    changed()
}

function piecesOf(message: UIMessage): string[] {
    const text = replyText(message)
    const { sentences, next } = takeSentences(text, 0, true)
    return [...sentences, spokenText(text.slice(next))].flatMap(sentence => speakablePieces(sentence))
}

// The first clip is asked once to learn whether the hub has a voice: the hub keeps it a moment, so the
// player that follows gets the same clip without a second generation.
async function hubVoiceFor(source: AudioSource | null): Promise<boolean> {
    if (hubSpeaks !== null || !source || typeof source !== 'object' || !('uri' in source) || !source.uri) return hubSpeaks ?? false
    const answer = await fetch(source.uri, { headers: source.headers }).catch(() => null)
    if (answer?.status === 501) hubSpeaks = false
    else if (answer?.ok) hubSpeaks = true
    return answer?.ok ?? false
}

// A reply of the coworker read out loud, in the voice its calls use: the hub's when it has one, else the phone's.
export async function readAloud(caller: Caller | null, message: UIMessage, locale: string): Promise<void> {
    stopReading()
    const pieces = piecesOf(message)
    if (!pieces.length) return
    const voice: CallVoice | null = callVoiceFor(locale, readCallPrefs().voices[locale])
    const hubSource = (text: string, previous: string | null) => (caller && voice ? speechSource(caller, NO_CALL_TOKEN, voice, locale, text, previous, 'read') : null)
    let useHub = hubSpeaks !== false
    const speaker = new Speaker(locale, (text, previous) => (useHub ? hubSource(text, previous) : null))
    const current: Reading = { messageId: message.id, speaker, line: null as unknown as Line }
    current.line = speaker.line(false, {
        onSaying: () => {},
        onWords: () => {},
        onLevel: () => {},
        onIdle: () => {
            if (reading === current) stopReading()
        },
    })
    reading = current
    changed()
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {})
    await speaker.prepare([])
    if (useHub) useHub = await hubVoiceFor(hubSource(pieces[0]!, null))
    if (reading !== current) return
    pieces.forEach(piece => current.line.say(piece))
}
