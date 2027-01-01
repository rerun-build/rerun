import { Listener } from './listener'

const mockHandlers = new Map<string, (event: unknown) => void>()
const mockStart = jest.fn()

jest.mock('expo-speech-recognition', () => ({
    ExpoSpeechRecognitionModule: {
        requestPermissionsAsync: async () => ({ granted: true }),
        supportsOnDeviceRecognition: () => false,
        addListener: (name: string, handler: (event: unknown) => void) => {
            mockHandlers.set(name, handler)
            return { remove: () => mockHandlers.delete(name) }
        },
        start: () => mockStart(),
        abort: () => mockHandlers.get('end')?.(null),
    },
}))

const REOPEN_MIC_MS = 250
const MIC_LEVEL_MS = 80

const micFails = () => {
    mockHandlers.get('error')?.({ error: 'audio-capture', message: 'The audio input is busy' })
    mockHandlers.get('end')?.(null)
    jest.advanceTimersByTime(REOPEN_MIC_MS)
}
const micFailsTimes = (times: number) => Array.from({ length: times }).forEach(micFails)
const sounds = (ms: number) => {
    for (let heard = 0; heard <= ms; heard += MIC_LEVEL_MS) {
        mockHandlers.get('volumechange')?.({ value: 0 })
        jest.advanceTimersByTime(MIC_LEVEL_MS)
    }
}
const hears = (transcript: string) => mockHandlers.get('result')?.({ results: [{ transcript }] })

async function openMic() {
    const events = { onTranscript: jest.fn(), onLevel: jest.fn(), onClosed: jest.fn(), onMicLost: jest.fn(), onMicBack: jest.fn(), onFailed: jest.fn() }
    const listener = new Listener('en-US', events, () => true, () => [])
    await listener.start()
    listener.resume()
    return { ...events, listener }
}

beforeEach(() => {
    jest.useFakeTimers()
    mockHandlers.clear()
    mockStart.mockClear()
})
afterEach(() => jest.useRealTimers())

describe('a microphone that is not ready', () => {
    it('opens again on its own, without a word to the caller', async () => {
        const events = await openMic()
        micFails()
        expect(mockStart).toHaveBeenCalledTimes(2)
        expect(events.onMicLost).not.toHaveBeenCalled()
        expect(events.onFailed).not.toHaveBeenCalled()
    })

    it('is reported once when it keeps failing, and still tried', async () => {
        const events = await openMic()
        micFailsTimes(9)
        expect(events.onMicLost).not.toHaveBeenCalled()
        micFailsTimes(5)
        expect(events.onMicLost).toHaveBeenCalledTimes(1)
        expect(events.onFailed).not.toHaveBeenCalled()
        expect(mockStart).toHaveBeenCalledTimes(15)
    })

    it('starts counting again once it has heard something', async () => {
        const events = await openMic()
        micFailsTimes(9)
        hears('hello')
        micFailsTimes(9)
        expect(events.onMicLost).not.toHaveBeenCalled()
        micFails()
        expect(events.onMicLost).toHaveBeenCalledTimes(1)
    })

    it('is back once it holds, without a word from the caller', async () => {
        const events = await openMic()
        micFailsTimes(10)
        sounds(500)
        expect(events.onMicBack).not.toHaveBeenCalled()
        sounds(1100)
        expect(events.onMicBack).toHaveBeenCalledTimes(1)
        micFailsTimes(9)
        expect(events.onMicLost).toHaveBeenCalledTimes(1)
    })

    it('is still reported when it opens, sends some sound and fails again each time', async () => {
        const events = await openMic()
        Array.from({ length: 10 }).forEach(() => {
            sounds(500)
            micFails()
        })
        expect(events.onMicLost).toHaveBeenCalledTimes(1)
        expect(events.onMicBack).not.toHaveBeenCalled()
    })

    it('forgets a failure once it holds, and keeps the total of the call', async () => {
        const events = await openMic()
        Array.from({ length: 12 }).forEach(() => {
            micFails()
            sounds(1100)
        })
        expect(events.onMicLost).not.toHaveBeenCalled()
        expect(events.onMicBack).not.toHaveBeenCalled()
        expect(events.listener.micFailures).toBe(12)
    })
})
