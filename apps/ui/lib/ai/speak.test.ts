import { callVoiceById } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { SpeechFailure, speechStream } from './speak'

const voice = callVoiceById('en-hope')!
const busy = (status: number) => new Response(JSON.stringify({ detail: { status: 'busy' } }), { status })
const mp3 = () => new Response(new Uint8Array([0x49, 0x44, 0x33]), { status: 200 })

describe('speechStream', () => {
    let elevenLabs: MockInstance<typeof fetch>

    beforeEach(() => {
        vi.stubEnv('ELEVENLABS_API_KEY', 'xi-test')
        elevenLabs = vi.spyOn(globalThis, 'fetch')
    })

    afterEach(() => {
        elevenLabs.mockRestore()
        vi.unstubAllEnvs()
    })

    it.each([429, 409])('tries again when ElevenLabs answers %i, and reads the next answer', async status => {
        elevenLabs.mockResolvedValueOnce(busy(status)).mockResolvedValueOnce(mp3())
        const stream = await speechStream('Hello.', voice, 'en', null)
        expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(new Uint8Array([0x49, 0x44, 0x33]))
        expect(elevenLabs).toHaveBeenCalledTimes(2)
    })

    it('gives up after three busy answers', async () => {
        elevenLabs.mockImplementation(async () => busy(429))
        const failure = speechStream('Hello.', voice, 'en', null)
        await expect(failure).rejects.toThrow('Speech failed (429)')
        await expect(failure).rejects.toMatchObject({ lasting: false })
        expect(elevenLabs).toHaveBeenCalledTimes(3)
    })

    it('does not try again on a refusal that will not change', async () => {
        elevenLabs.mockResolvedValue(busy(401))
        const failure = speechStream('Hello.', voice, 'en', null)
        await expect(failure).rejects.toThrow('Speech failed (401)')
        await expect(failure).rejects.toBeInstanceOf(SpeechFailure)
        await expect(failure).rejects.toMatchObject({ lasting: true })
        expect(elevenLabs).toHaveBeenCalledOnce()
    })
})
