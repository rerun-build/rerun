import { openRouterApiBase, type AiRegion } from '@rerun/contracts'

import { AppError } from '@/lib/i18n/action-error'

// Speech-to-text for the composer's voice messages. Whisper large v3 turbo through OpenRouter,
// asking for groq first: it is the lowest-latency of the two providers serving that model, and
// fallbacks stay on so a groq outage degrades speed rather than breaking the feature. Measured
// end to end at ~0.9s for 4s of speech. OpenRouter's transcription endpoint does not currently
// seem to act on `provider.order`; the field is kept because it costs nothing and states the
// intent for the day it does.
//
// Base64 JSON rather than the multipart form: it is the shape that carries the provider block.

const MODEL = process.env.RERUN_TRANSCRIBE_MODEL ?? 'openai/whisper-large-v3-turbo'
// No provider of the Europe route serves Whisper (17/12/2026): Mistral's transcription model does.
const EU_MODEL = process.env.RERUN_TRANSCRIBE_EU_MODEL ?? 'mistralai/voxtral-mini-transcribe'

// The model of the workspace's route, and the extra fields (`response_format`, `language`, `prompt`)
// a caller adds to OpenRouter's transcription request.
export type TranscriptionRequest = { input_audio: { data: string; format: string }; response_format?: 'json' | 'verbose_json'; language?: string; prompt?: string }

export function transcriptionModelOf(region: AiRegion): string {
    return region === 'eu' ? EU_MODEL : MODEL
}

export function fetchTranscription(apiKey: string, request: TranscriptionRequest, region: AiRegion, signal?: AbortSignal): Promise<Response> {
    return fetch(`${openRouterApiBase(region)}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ...request,
            model: transcriptionModelOf(region),
            ...(region === 'eu' ? {} : { provider: { order: ['groq'], allow_fallbacks: true } }),
        }),
        signal,
    })
}

// `region`: the route of the workspace whose audio it is.
export async function transcribeAudio(audio: Uint8Array, format: string, signal?: AbortSignal, region: AiRegion = 'global'): Promise<string> {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) throw new AppError('transcriptionNotConfigured')

    const res = await fetchTranscription(apiKey, { input_audio: { data: Buffer.from(audio).toString('base64'), format } }, region, signal)

    if (!res.ok) {
        const detail = await res.text().catch(() => '')
        throw detail ? new AppError('transcriptionFailedBecause', { status: res.status, detail: detail.slice(0, 200) }) : new AppError('transcriptionFailedStatus', { status: res.status })
    }

    const payload: unknown = await res.json()
    const text = (payload as { text?: unknown }).text
    if (typeof text !== 'string') throw new AppError('transcriptionReturnedNoText')
    return text.trim()
}
