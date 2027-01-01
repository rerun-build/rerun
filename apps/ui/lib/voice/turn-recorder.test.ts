import { TURN_SILENCE_MS } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TurnRecorder, type Utterance } from './turn-recorder'

const RATE = 48_000
let voice = { from: Infinity, to: Infinity }

class FakeRecorder {
    static isTypeSupported = (mimeType: string) => mimeType === 'audio/webm'
    state = 'inactive'
    ondataavailable: ((event: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    start() {
        this.state = 'recording'
    }
    stop() {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob(['sound']) })
        this.onstop?.()
    }
}

class FakeContext {
    sampleRate = RATE
    createAnalyser = () => ({
        fftSize: 0,
        getByteTimeDomainData: (samples: Uint8Array) => {
            const now = Date.now()
            samples.forEach((_, i) => {
                const at = now - ((samples.length - i) * 1000) / RATE
                samples[i] = at >= voice.from && at < voice.to ? 160 : 128
            })
        },
    })
    createMediaStreamSource = () => ({ connect: () => {} })
    close = async () => {}
}

beforeEach(() => {
    vi.useFakeTimers()
    voice = { from: Infinity, to: Infinity }
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    vi.stubGlobal('AudioContext', FakeContext)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } })
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

// `frozenMs`: how long the page stands still from the moment the voice starts.
async function heardAfter(voiceMs: number, frozenMs = 0): Promise<Utterance[]> {
    const heard: Utterance[] = []
    const recorder = new TurnRecorder(null, { onLevel: () => {}, onUtterance: utterance => heard.push(utterance) })
    await recorder.start()
    vi.advanceTimersByTime(1000)
    voice = { from: Date.now(), to: Date.now() + voiceMs }
    vi.setSystemTime(Date.now() + frozenMs)
    vi.advanceTimersByTime(voiceMs + TURN_SILENCE_MS + 100)
    recorder.dispose()
    return heard
}

describe('what the microphone of a call takes for a voice', () => {
    it('hears a lone "Oui", over in 200 ms', async () => {
        expect(await heardAfter(200)).toHaveLength(1)
    })

    it('hears it when the page stood still all along', async () => {
        const startedAt = Date.now() + 1000
        const [utterance] = await heardAfter(200, 500)
        expect(Math.abs(utterance!.startedAt - startedAt)).toBeLessThanOrEqual(100)
    })

    it('leaves out a click', async () => {
        expect(await heardAfter(60)).toHaveLength(0)
    })
})
