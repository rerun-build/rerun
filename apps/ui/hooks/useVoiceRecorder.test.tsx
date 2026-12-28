// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setMicrophone } from '@/lib/voice/microphone'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/lib/voice/recording', () => ({
    MAX_RECORDING_MS: 300_000,
    RECORDING_BITS_PER_SECOND: 64_000,
    markRecordingFormatBroken: () => {},
    pickRecordingFormat: () => ({ extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' }),
    pickBackupFormat: () => null,
}))

class FakeRecorder extends EventTarget {
    state = 'inactive'
    start() {
        this.state = 'recording'
    }
    stop() {
        this.state = 'inactive'
        this.dispatchEvent(new Event('stop'))
    }
}

class FakeAudioContext {
    createAnalyser = () => ({ fftSize: 0, getByteTimeDomainData: () => {} })
    createMediaStreamSource = () => ({ connect: () => {} })
    resume = () => Promise.resolve()
    close = () => Promise.resolve()
}

const stream = { getTracks: () => [{ stop: () => {} }] } as unknown as MediaStream
const getUserMedia = vi.fn()
const onError = vi.fn()

const { useVoiceRecorder } = await import('./useVoiceRecorder')

type Recorder = ReturnType<typeof useVoiceRecorder>

let container: HTMLDivElement
let root: Root
const handle: { recorder?: Recorder } = {}

function Harness() {
    const recorder = useVoiceRecorder({ onError, onLimitReached: () => {} })
    useEffect(() => {
        handle.recorder = recorder
    })
    return null
}

const missing = () => Object.assign(new Error('gone'), { name: 'OverconstrainedError' })

async function start() {
    await act(async () => {
        await handle.recorder?.start()
    })
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    vi.stubGlobal('AudioContext', FakeAudioContext)
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
    getUserMedia.mockReset().mockResolvedValue(stream)
    onError.mockReset()
    container = document.createElement('div')
    root = createRoot(container)
    act(() => root.render(createElement(Harness)))
})

afterEach(() => {
    act(() => root.unmount())
    localStorage.clear()
    vi.unstubAllGlobals()
})

describe('useVoiceRecorder', () => {
    it('records from the system default when no microphone is chosen', async () => {
        await start()
        expect(getUserMedia).toHaveBeenCalledOnce()
        expect(getUserMedia.mock.calls[0][0].audio.deviceId).toBeUndefined()
        expect(handle.recorder?.status).toBe('recording')
    })

    it('records from the microphone chosen in Preferences', async () => {
        setMicrophone('usb-mic')
        await start()
        expect(getUserMedia).toHaveBeenCalledOnce()
        expect(getUserMedia.mock.calls[0][0].audio.deviceId).toEqual({ exact: 'usb-mic' })
    })

    it('falls back to the default when the chosen microphone is unplugged, and keeps the choice', async () => {
        setMicrophone('usb-mic')
        getUserMedia.mockRejectedValueOnce(missing())
        await start()
        expect(getUserMedia).toHaveBeenCalledTimes(2)
        expect(getUserMedia.mock.calls[1][0].audio.deviceId).toBeUndefined()
        expect(handle.recorder?.status).toBe('recording')
        expect(onError).not.toHaveBeenCalled()
        expect(localStorage.getItem('rerun:microphone')).toBe('usb-mic')
    })

    it('says there is no microphone when even the default is missing', async () => {
        getUserMedia.mockRejectedValueOnce(missing())
        await start()
        expect(getUserMedia).toHaveBeenCalledOnce()
        expect(onError).toHaveBeenCalledWith('noMicrophone', 'noMicrophone')
    })

    it('never retries a refusal on another microphone', async () => {
        setMicrophone('usb-mic')
        getUserMedia.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
        await start()
        expect(getUserMedia).toHaveBeenCalledOnce()
        expect(onError).toHaveBeenCalledWith('microphoneBlocked', 'denied')
    })
})
