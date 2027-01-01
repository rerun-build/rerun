import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { forwardMeetingTranscription } from '@/lib/meetings/transcription'
import { transcribeAudio, transcribeCallTurn } from './transcribe'

const NAMES = ['Executive Assistant', 'Linear', 'Folk', 'HubSpot']
const audio = new Uint8Array([1])
const HOSTS = { order: ['groq', 'deepinfra'], ignore: ['primeintellect'], allow_fallbacks: true }
const upstream = vi.fn()

function hears(text: string, avg_logprob = -0.3) {
    upstream.mockResolvedValue(Response.json({ text, segments: [{ avg_logprob }] }))
}

const sent = () => JSON.parse(String(upstream.mock.calls[0]![1].body))

beforeEach(() => {
    upstream.mockReset()
    vi.stubGlobal('fetch', upstream)
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key')
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
})

describe('what is said on a call', () => {
    it('is transcribed with the names to expect, which groq alone is given', async () => {
        const prompt = 'Executive Assistant, Linear, Folk, HubSpot'
        hears(' Ouvre Linear')
        expect(await transcribeCallTurn(audio, 'webm', NAMES, 'global')).toBe('Ouvre Linear')
        expect(sent()).toMatchObject({ response_format: 'verbose_json', provider: { ...HOSTS, options: { groq: { prompt } } } })
        expect(Object.keys(sent().provider.options)).toEqual(['groq'])
        expect(sent()).not.toHaveProperty('names')
    })

    it('keeps the list of names within what the model reads', async () => {
        hears('Oui.')
        await transcribeCallTurn(audio, 'webm', Array.from({ length: 50 }, (_, i) => `A rather long name ${i}`), 'global')
        expect(sent().provider.options.groq.prompt.length).toBeLessThanOrEqual(600)
    })

    it('is nothing for a cough or a thud written as words, or the names recited over a breath', async () => {
        for (const [text, logprob] of [[' you', -0.98], [' Cough, cough, cough.', -0.44], [' Bum', -1.43], [' Tch.', -0.36], [' Pfff', -0.81], [' Hahahaha', -0.37], ['Ha ha ha!', -0.4]] as const) {
            hears(text, logprob)
            expect(await transcribeCallTurn(audio, 'webm', NAMES, 'global')).toBe('')
        }
        hears(' Assistant, Linear, Folk, HubSp')
        expect(await transcribeCallTurn(audio, 'webm', NAMES, 'global')).toBe('')
        hears(' Scout, Linear')
        expect(await transcribeCallTurn(audio, 'webm', ['Scout', 'Linear'], 'global')).toBe('')
    })

    it('keeps names listed as an answer, in an order that is not the one of the list', async () => {
        hears('HubSpot, Linear, Folk.')
        expect(await transcribeCallTurn(audio, 'webm', NAMES, 'global')).toBe('HubSpot, Linear, Folk.')
    })

    it('hands no names to the model of the Europe route', async () => {
        hears('Ouvre Linear')
        await transcribeCallTurn(audio, 'webm', NAMES, 'eu')
        expect(JSON.stringify(sent())).not.toContain('HubSpot')
    })

    it('keeps a lone word, a sentence said softly and an answer made of names', async () => {
        for (const [text, logprob] of [['Oui,', -0.8], ['Stop', -1.11], ['Thank you', -1], ['Executive Assistant,', -0.3], ['Linear', -0.4], ['Tu peux regarder demain ?', -1.3], ['HubSpot et Folk', -0.3], ['Folk, et puis Linear', -0.3], ['Folk, stop', -0.3], ['Assistant, non', -0.3], ['Linear, Folk.', -0.3]] as const) {
            hears(text, logprob)
            expect(await transcribeCallTurn(audio, 'webm', NAMES, 'global')).toBe(text)
        }
    })
})

describe('a voice message', () => {
    it('is transcribed as before', async () => {
        hears(' you', -1.2)
        expect(await transcribeAudio(audio, 'webm')).toBe('you')
        expect(sent()).toEqual({ input_audio: { data: 'AQ==', format: 'webm' }, model: 'openai/whisper-large-v3-turbo', provider: HOSTS })
    })
})

type Routing = { order?: string[]; ignore?: string[]; allow_fallbacks?: boolean }

const WHISPER_HOSTS = ['groq', 'primeintellect', 'deepinfra']

let saturatedHosts: string[] = []

// OpenRouter while some hosts are saturated: it moves on from a 429, but a host's 400 is its final answer.
function saturatedOpenRouter(_url: string, init: RequestInit): Promise<Response> {
    const { order = [], ignore = [], allow_fallbacks = true }: Routing = JSON.parse(String(init.body)).provider ?? {}
    const others = allow_fallbacks ? WHISPER_HOSTS.filter(host => !order.includes(host)) : []
    const host = [...order, ...others].find(candidate => !saturatedHosts.includes(candidate) && !ignore.includes(candidate))
    if (!host) return Promise.resolve(new Response('busy', { status: 429 }))
    if (host === 'primeintellect') return Promise.resolve(Response.json({ error: { message: 'Invalid transcription request (audio).', code: 400 } }, { status: 400 }))
    return Promise.resolve(Response.json({ text: ` Heard by ${host}. ` }))
}

describe('transcription while groq is saturated', () => {
    const openRouter = vi.fn(saturatedOpenRouter)

    beforeEach(() => {
        saturatedHosts = ['groq']
        vi.stubEnv('OPENROUTER_API_KEY', 'hub-key')
        vi.stubGlobal('fetch', openRouter)
        openRouter.mockClear()
    })

    afterEach(() => {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
    })

    it('still hears a voice message of the desktop app', async () => {
        expect(await transcribeAudio(new Uint8Array([1, 2, 3]), 'm4a')).toBe('Heard by deepinfra.')
    })

    it('never falls back on the host that refuses its recording, even with deepinfra saturated too', async () => {
        saturatedHosts = ['groq', 'deepinfra']
        await expect(transcribeAudio(new Uint8Array([1, 2, 3]), 'm4a')).rejects.toMatchObject({ code: 'transcriptionFailedBecause', params: { status: 429 } })
    })

    it('still hears what is said on a call', async () => {
        expect(await transcribeCallTurn(new Uint8Array([1, 2, 3]), 'm4a', NAMES, 'global')).toBe('Heard by deepinfra.')
    })

    it('still hears a meeting', async () => {
        const { response } = await forwardMeetingTranscription('hub-key', { input_audio: { data: 'UklGRg==', format: 'wav' } }, 'global')
        expect(await response.json()).toMatchObject({ text: expect.stringContaining('deepinfra') })
    })

    it('leaves the choice of the host to OpenRouter on the Europe route', async () => {
        await transcribeAudio(new Uint8Array([1, 2, 3]), 'm4a', undefined, 'eu').catch(() => undefined)
        expect(JSON.parse(String(openRouter.mock.calls[0][1].body))).not.toHaveProperty('provider')
    })
})
