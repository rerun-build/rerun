import { openRouterApiBase, spokenWordsOf, type AiRegion } from '@rerun/contracts'

import { AppError } from '@/lib/i18n/action-error'

// Speech-to-text for voice messages and for what is said on a call of the web app. Whisper large v3
// turbo through OpenRouter, asking for groq first, the lowest-latency host of that model (~0.4s for 3s of
// speech), then deepinfra when groq is saturated, which it often is. Fallbacks stay on past those two:
// RERUN_TRANSCRIBE_MODEL may name a model neither of them serves.
//
// Base64 JSON rather than the multipart form: it is the shape that carries the provider block.

const MODEL = process.env.RERUN_TRANSCRIBE_MODEL ?? 'openai/whisper-large-v3-turbo'
// No provider of the Europe route serves Whisper (17/12/2026): Mistral's transcription model does.
const EU_MODEL = process.env.RERUN_TRANSCRIBE_EU_MODEL ?? 'mistralai/voxtral-mini-transcribe'

// PrimeIntellect refuses the fragmented mp4 Chromium records (01/01/2027), and OpenRouter takes its 400
// for the final answer instead of trying the next host.
const HOSTS = { order: ['groq', 'deepinfra'], ignore: ['primeintellect'], allow_fallbacks: true }

// The model of the workspace's route, and the extra fields (`response_format`, `language`, `prompt`)
// a caller adds to OpenRouter's transcription request. `names`: words the recording may hold, handed to
// groq alone, in its own options: DeepInfra writes worse with them, and the model of the Europe route takes
// no such hint.
export type TranscriptionRequest = { names?: readonly string[]; input_audio: { data: string; format: string }; response_format?: 'json' | 'verbose_json'; language?: string; prompt?: string }

export function transcriptionModelOf(region: AiRegion): string {
    return region === 'eu' ? EU_MODEL : MODEL
}

const MAX_PROMPT_CHARS = 600

function namesPrompt(names: readonly string[]): string {
    let prompt = ''
    for (const name of names) {
        const next = prompt ? `${prompt}, ${name}` : name
        if (next.length > MAX_PROMPT_CHARS) break
        prompt = next
    }
    return prompt
}

export function fetchTranscription(apiKey: string, { names = [], ...request }: TranscriptionRequest, region: AiRegion, signal?: AbortSignal): Promise<Response> {
    const prompt = namesPrompt(names)
    return fetch(`${openRouterApiBase(region)}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ...request,
            model: transcriptionModelOf(region),
            ...(region === 'eu' ? {} : { provider: prompt ? { ...HOSTS, options: { groq: { prompt } } } : HOSTS }),
        }),
        signal,
    })
}

type Transcript = { text: string; segments: { avg_logprob?: number }[] }

// `region`: the route of the workspace whose audio it is.
export async function transcribeAudio(audio: Uint8Array, format: string, signal?: AbortSignal, region: AiRegion = 'global'): Promise<string> {
    return (await transcribe({ input_audio: inputAudio(audio, format) }, region, signal)).text
}

// Under this, a lone word is a guess: a brisk "Stop" or "No" comes back around -1.1, a noise under -1.25.
const GUESSED_LOGPROB = -1.2
// What Whisper writes over a cough, a sigh, a laugh, a breath or a knock, once or many times over. With names to
// expect it writes more of them as sounds ("Tch", "Pfff", "Hahaha").
const NOISE_WORD = /^(?:cough|sigh|laughter|you|bang|boom|tch|tsk|pf+t?|f{2,}|z{2,}|(?:ha)+)$/

// One thing said on a call, or nothing for a noise: Whisper turns a cough into "Cough, cough", a thud into a
// word, a breath into the list of names it was given. A guess is only dropped when it is a lone word, so a
// sentence said softly always goes through.
export async function transcribeCallTurn(audio: Uint8Array, format: string, names: readonly string[], region: AiRegion): Promise<string> {
    const { text, segments } = await transcribe({ input_audio: inputAudio(audio, format), response_format: 'verbose_json', names }, region)
    const words = spokenWordsOf(text)
    const guessed = segments.length > 0 && segments.every(segment => (segment.avg_logprob ?? 0) < GUESSED_LOGPROB)
    const noise = (words.length === 1 && guessed) || words.every(word => NOISE_WORD.test(word))
    return noise || recitesNames(text, names) ? '' : text
}

// The list given back in its own order, commas included; its last name may be cut short. Names in another order,
// or two of a longer list, are an answer ("HubSpot, Linear, Folk").
function recitesNames(text: string, names: readonly string[]): boolean {
    if (!/,\s*\S/.test(text)) return false
    const list = names.flatMap(spokenWordsOf)
    const words = spokenWordsOf(text)
    return words.length >= Math.min(3, list.length) && ` ${list.join(' ')}`.includes(` ${words.join(' ')}`)
}

function inputAudio(audio: Uint8Array, format: string): TranscriptionRequest['input_audio'] {
    return { data: Buffer.from(audio).toString('base64'), format }
}

async function transcribe(request: TranscriptionRequest, region: AiRegion, signal?: AbortSignal): Promise<Transcript> {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) throw new AppError('transcriptionNotConfigured')

    const res = await fetchTranscription(apiKey, request, region, signal)

    if (!res.ok) {
        const detail = await res.text().catch(() => '')
        throw detail ? new AppError('transcriptionFailedBecause', { status: res.status, detail: detail.slice(0, 200) }) : new AppError('transcriptionFailedStatus', { status: res.status })
    }

    const payload: unknown = await res.json()
    const { text, segments } = payload as { text?: unknown; segments?: unknown }
    if (typeof text !== 'string') throw new AppError('transcriptionReturnedNoText')
    return { text: text.trim(), segments: Array.isArray(segments) ? (segments as Transcript['segments']) : [] }
}
