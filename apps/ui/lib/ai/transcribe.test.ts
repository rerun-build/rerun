import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { transcribeAudio, transcribeCallTurn } from './transcribe'

const NAMES = ['Executive Assistant', 'Linear', 'Folk', 'HubSpot']
const audio = new Uint8Array([1])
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
    it('is transcribed with the names to expect, whichever provider answers', async () => {
        const prompt = 'Executive Assistant, Linear, Folk, HubSpot'
        hears(' Ouvre Linear')
        expect(await transcribeCallTurn(audio, 'webm', NAMES, 'global')).toBe('Ouvre Linear')
        expect(sent()).toMatchObject({ response_format: 'verbose_json', provider: { order: ['groq', 'primeintellect'], allow_fallbacks: true, options: { groq: { prompt }, primeintellect: { prompt } } } })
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
        expect(sent()).toEqual({ input_audio: { data: 'AQ==', format: 'webm' }, model: 'openai/whisper-large-v3-turbo', provider: { order: ['groq'], allow_fallbacks: true } })
    })
})
