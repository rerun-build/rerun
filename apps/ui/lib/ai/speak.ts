import { captureServer } from '@rerun/analytics/server'
import type { SpeechSource } from '@rerun/analytics'
import { sleep, type CallVoice } from '@rerun/contracts'

// What a coworker says on a call, read out loud by ElevenLabs. The hub only speaks when it holds a
// key: without one (a self-hosted install that set none), the phone reads the answer with its own voice.
const ELEVENLABS_ENDPOINT = 'https://api.elevenlabs.io/v1/text-to-speech'
const ELEVENLABS_MODEL = 'eleven_flash_v2_5'
// 64 kbit/s: the first bytes of a short sentence arrive sooner than at 128, with no audible loss on a phone.
const ELEVENLABS_FORMAT = 'mp3_44100_64'
const ELEVENLABS_SETTINGS = { stability: 0.45, similarity_boost: 0.8, style: 0, use_speaker_boost: true, speed: 1.05 }
export const SPEAK_CONTEXT_CHARS = 300
// A generation holds one of the hub's few places at ElevenLabs while it streams: one that hangs lets it
// go well before undici's 300 s, and far later than any sentence takes.
export const SPEECH_TIMEOUT_MS = 20_000
// Rerun's ElevenLabs plan runs 6 generations at once and refuses the 7th (429), for every call of every
// workspace: one place stays free for anything else on the same key.
const ELEVENLABS_CONCURRENCY = 5
// ElevenLabs asks to try again shortly when it is busy: too many generations (429), or the same voice
// being set up by another request (409 already_running).
const ELEVENLABS_BUSY = new Set([409, 429])
const ELEVENLABS_ATTEMPTS = 3
const ELEVENLABS_RETRY_MS = 300

// A refusal ElevenLabs would repeat (a key or a quota, a voice or a language it refuses) is `lasting`;
// being busy or failing on its side is not.
export class SpeechFailure extends Error {
    readonly lasting: boolean

    constructor(
        readonly status: number,
        detail: string,
    ) {
        super(`Speech failed (${status})${detail ? `: ${detail.slice(0, 200)}` : ''}`)
        this.lasting = status < 500 && !ELEVENLABS_BUSY.has(status)
    }
}

let speaking = 0
const waitingTurn: (() => void)[] = []

// A generation counts against the plan until its stream is read to the end, so `run` holds its place
// for the whole read, and the next sentence starts as soon as one finishes.
export async function withSpeechSlot<T>(run: () => Promise<T>): Promise<T> {
    if (speaking >= ELEVENLABS_CONCURRENCY) await new Promise<void>(resolve => waitingTurn.push(resolve))
    else speaking += 1
    try {
        return await run()
    } finally {
        const next = waitingTurn.shift()
        if (next) next()
        else speaking -= 1
    }
}

export function speechAvailable(): boolean {
    return Boolean(process.env.ELEVENLABS_API_KEY)
}

// `previous` is what the voice said just before: ElevenLabs reads the new sentence in its continuity,
// so an answer said a sentence at a time keeps one intonation instead of restarting at each full stop.
// Without `language`, a voice reads another language with its own accent.
export async function speechStream(text: string, voice: CallVoice, language: string, previous: string | null, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const apiKey = process.env.ELEVENLABS_API_KEY
    if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set')
    const body = { text, model_id: ELEVENLABS_MODEL, voice_settings: ELEVENLABS_SETTINGS, language_code: language, ...(previous && { previous_text: previous.slice(-SPEAK_CONTEXT_CHARS) }) }
    for (let attempt = 1; ; attempt++) {
        const res = await fetch(`${ELEVENLABS_ENDPOINT}/${voice.elevenLabsId}/stream?output_format=${ELEVENLABS_FORMAT}`, { method: 'POST', headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
        if (res.ok && res.body) return res.body
        const detail = await res.text().catch(() => '')
        if (!ELEVENLABS_BUSY.has(res.status) || attempt >= ELEVENLABS_ATTEMPTS) throw new SpeechFailure(res.status, detail)
        await sleep(ELEVENLABS_RETRY_MS * attempt)
    }
}

// Who a sentence was read for, to count what the voice costs.
export type SpeechUse = { workspaceId: number; source: SpeechSource; callId: string | null }

// ElevenLabs bills each character of the text it reads, never the `previous_text` it is given: counted
// once a sentence streamed to its end, for the team's numbers of what the voice costs.
export function countSpeech(use: SpeechUse, text: string, voice: CallVoice): void {
    const properties = { characters: text.length, source: use.source, voice: voice.id, model: ELEVENLABS_MODEL, call_id: use.callId }
    captureServer(`workspace:${use.workspaceId}`, 'voice_synthesized', properties, { workspaceId: use.workspaceId, anonymous: true }).catch((err: unknown) => console.warn('[voice] speech not counted', err instanceof Error ? err.message : err))
}
