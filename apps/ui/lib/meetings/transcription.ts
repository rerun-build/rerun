import type { AiRegion } from '@rerun/contracts'
import { z } from 'zod'

import { fetchTranscription, type TranscriptionRequest } from '@/lib/ai/transcribe'

// What the bot of a coworker in a call sends the hub: one window of a speaker's audio, at most 30 s of
// 16 kHz WAV (about 1.3 MB in base64), in OpenRouter's JSON shape. The hub adds the model and the key.
const MAX_AUDIO_BASE64 = 4_000_000

const meetingTranscriptionRequestSchema = z.object({
    input_audio: z.object({ data: z.string().min(1).max(MAX_AUDIO_BASE64), format: z.enum(['wav', 'flac']) }),
    response_format: z.enum(['json', 'verbose_json']).optional(),
    language: z.string().max(16).optional(),
    prompt: z.string().max(2000).optional(),
})

export async function readMeetingTranscriptionRequest(req: Request): Promise<TranscriptionRequest | null> {
    const parsed = meetingTranscriptionRequestSchema.safeParse(await req.json().catch(() => null))
    return parsed.success ? parsed.data : null
}

type ForwardedTranscription = { response: Response; costUsd: number | null }

// The answer goes back to the bot as OpenRouter wrote it (segments, language, usage); the cost it names
// is what a Rerun Cloud workspace is billed.
export async function forwardMeetingTranscription(apiKey: string, request: TranscriptionRequest, region: AiRegion, signal?: AbortSignal): Promise<ForwardedTranscription> {
    const upstream = await fetchTranscription(apiKey, { ...request, response_format: request.response_format ?? 'verbose_json' }, region, signal)
    const body = await upstream.text()
    if (!upstream.ok) {
        console.error('[meetings] transcription refused upstream', { status: upstream.status, body: body.slice(0, 500) })
        return { response: Response.json({ error: 'transcription_failed' }, { status: upstream.status >= 500 ? 502 : upstream.status }), costUsd: null }
    }
    let costUsd: number | null = null
    try {
        const cost = (JSON.parse(body) as { usage?: { cost?: unknown } }).usage?.cost
        costUsd = typeof cost === 'number' ? cost : null
    } catch {
        return { response: Response.json({ error: 'transcription_failed' }, { status: 502 }), costUsd: null }
    }
    return { response: new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }), costUsd }
}
