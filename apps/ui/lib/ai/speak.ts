// Text-to-speech for the call prototype: what a coworker says, read by a real voice. ElevenLabs
// directly when Rerun holds a key for it, which lets a voice be told the language it speaks; the other
// voices go through OpenRouter like the transcription. The voices a caller may ask for are named
// here: the route never forwards a model or a voice it was handed.

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/audio/speech'
const ELEVENLABS_ENDPOINT = 'https://api.elevenlabs.io/v1/text-to-speech'
const ELEVENLABS_MODEL = 'eleven_flash_v2_5'
// 64 kbit/s: the first bytes of a short sentence arrive sooner than at 128, with no audible loss on a phone.
const ELEVENLABS_FORMAT = 'mp3_44100_64'
const ELEVENLABS_SETTINGS = { stability: 0.45, similarity_boost: 0.8, style: 0, use_speaker_boost: true, speed: 1.05 }
const GROK_VOICE = 'x-ai/grok-voice-tts-1.0'
const MAX_CONTEXT_CHARS = 300

type CallVoice = { provider: 'elevenlabs'; voiceId: string } | { provider: 'openrouter'; model: string; voice: string }

export const CALL_VOICES: Record<string, CallVoice> = {
    lucie: { provider: 'elevenlabs', voiceId: 'YxrwjAKoUKULGd0g8K9Y' },
    maxime: { provider: 'elevenlabs', voiceId: '5Qfm4RqcAer0xoyWtoHC' },
    marcel: { provider: 'elevenlabs', voiceId: 'kENkNtk0xyzG09WW40xE' },
    emilie: { provider: 'elevenlabs', voiceId: 'd3AXX0BlgJHYFCuH9X88' },
    jessica: { provider: 'elevenlabs', voiceId: 'cgSgspJ2msm6clMCkdW9' },
    eric: { provider: 'elevenlabs', voiceId: 'cjVigY5qzO86Huf0OWal' },
    clement: { provider: 'elevenlabs', voiceId: '93fZZLAFtA4IzDHe9hWh' },
    leo: { provider: 'openrouter', model: GROK_VOICE, voice: 'leo' },
    marie: { provider: 'openrouter', model: 'mistralai/voxtral-mini-tts-3-0', voice: 'fr_marie_neutral' },
}

// `previous` is what the voice said just before: ElevenLabs reads the new sentence in its continuity,
// so an answer said a sentence at a time keeps one intonation instead of restarting at each full stop.
function speechRequest(text: string, voice: CallVoice, language: string | null, previous: string | null): { url: string; init: RequestInit } {
    if (voice.provider === 'elevenlabs') {
        const apiKey = process.env.ELEVENLABS_API_KEY
        if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set')
        // Without the language, an English voice reads French with its own accent.
        const body = { text, model_id: ELEVENLABS_MODEL, voice_settings: ELEVENLABS_SETTINGS, ...(language && { language_code: language }), ...(previous && { previous_text: previous.slice(-MAX_CONTEXT_CHARS) }) }
        return { url: `${ELEVENLABS_ENDPOINT}/${voice.voiceId}/stream?output_format=${ELEVENLABS_FORMAT}`, init: { method: 'POST', headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } }
    }
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set')
    return { url: OPENROUTER_ENDPOINT, init: { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: voice.model, input: text, voice: voice.voice, response_format: 'mp3' }) } }
}

export async function speechStream(text: string, voice: CallVoice, language: string | null, previous: string | null, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const { url, init } = speechRequest(text, voice, language, previous)
    const res = await fetch(url, { ...init, signal })
    if (!res.ok || !res.body) {
        const detail = await res.text().catch(() => '')
        throw new Error(`Speech failed (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`)
    }
    return res.body
}
