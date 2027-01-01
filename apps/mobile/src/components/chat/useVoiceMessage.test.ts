import { act, renderHook } from '@testing-library/react-native'
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { Platform } from 'react-native'

import { MAX_RECORDING_MS } from '@rerun/contracts'

import { useVoiceMessage, type VoiceSender } from './useVoiceMessage'

// How long the recorder says it has been recording: the cap is read from it.
let mockElapsedMs = 0
const mockStop = jest.fn(async () => {})
jest.mock('expo-audio', () => ({
    RecordingPresets: { HIGH_QUALITY: {} },
    requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
    setAudioModeAsync: jest.fn(async () => {}),
    useAudioRecorder: () => ({ uri: 'file:///recording.m4a', record: jest.fn(() => void mockSteps.push('record')), stop: jest.fn(async () => {
        mockSteps.push('stop')
        await mockStop()
    }), prepareToRecordAsync: jest.fn(async () => void mockSteps.push('prepare')), getStatus: () => ({ metering: -20, durationMillis: mockElapsedMs }) }),
}))

// The order of the calls on the recorder: the microphone is picked between the prepare and the record,
// and let go of once the recorder has stopped.
const mockSteps: string[] = []
jest.mock('@/lib/microphone', () => ({
    takeMicrophone: jest.fn(async () => {
        mockSteps.push('pick')
        return () => void mockSteps.push('release')
    }),
}))

jest.mock('expo-keep-awake', () => ({
    activateKeepAwakeAsync: jest.fn(async () => {}),
    deactivateKeepAwake: jest.fn(async () => {}),
}))

const sender = { transcribe: jest.fn(async () => 'hello'), send: jest.fn(async () => {}) }

beforeEach(() => {
    jest.clearAllMocks()
    mockElapsedMs = 0
    mockSteps.length = 0
})

describe('the microphone a voice message records from', () => {
    it('RER-1699: is the one chosen in Preferences, picked once the recorder is prepared', async () => {
        await recording()
        expect(mockSteps).toEqual(['prepare', 'pick', 'record'])
    })

    it('RER-1699: is let go of once the recorder has stopped', async () => {
        const { result } = await recording()
        await act(async () => {
            await result.current.discard()
        })
        expect(mockSteps).toEqual(['prepare', 'pick', 'record', 'stop', 'release'])
    })
})

async function recording() {
    const hook = await renderHook(() => useVoiceMessage(sender))
    await act(async () => {
        await hook.result.current.start()
    })
    return hook
}

describe('the screen while a voice message records', () => {
    it('RER-1088: stays on, so Android neither silences the microphone nor pauses the recorder', async () => {
        await recording()
        expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1)
        expect(deactivateKeepAwake).not.toHaveBeenCalled()
    })

    it('may turn off again once the recording is sent', async () => {
        const { result } = await recording()
        await act(async () => {
            await result.current.finish()
        })
        expect(deactivateKeepAwake).toHaveBeenCalledWith(jest.mocked(activateKeepAwakeAsync).mock.calls[0][0])
    })

    it('may turn off again once the recording is discarded', async () => {
        const { result } = await recording()
        await act(async () => {
            await result.current.discard()
        })
        expect(deactivateKeepAwake).toHaveBeenCalledWith(jest.mocked(activateKeepAwakeAsync).mock.calls[0][0])
    })

    it('may turn off again when the composer goes away mid-recording', async () => {
        const { unmount } = await recording()
        await unmount()
        expect(deactivateKeepAwake).toHaveBeenCalledWith(jest.mocked(activateKeepAwakeAsync).mock.calls[0][0])
    })

    it('is left alone when nothing records', async () => {
        jest.mocked(requestRecordingPermissionsAsync).mockResolvedValueOnce({ granted: false } as Awaited<ReturnType<typeof requestRecordingPermissionsAsync>>)
        const { result } = await renderHook(() => useVoiceMessage(sender))
        await act(async () => {
            await result.current.start()
        })
        expect(result.current.status).toBe('idle')
        expect(activateKeepAwakeAsync).not.toHaveBeenCalled()
    })
})

describe('a locked screen while a voice message records', () => {
    // RER-1343: expo-audio pauses every recorder when the app leaves the screen, unless told otherwise.
    it('keeps recording on iOS, which has the audio background mode', async () => {
        await recording()
        expect(setAudioModeAsync).toHaveBeenCalledWith(expect.objectContaining({ allowsRecording: true, allowsBackgroundRecording: Platform.OS === 'ios' }))
    })
})

describe('a voice message', () => {
    it('is handed over as it was recorded, and frees the composer', async () => {
        const keep = jest.fn()
        const { result } = await renderHook(() => useVoiceMessage({ keep }))
        await act(async () => {
            await result.current.start()
        })
        await act(async () => {
            await result.current.finish()
        })
        expect(keep).toHaveBeenCalledWith(expect.objectContaining({ uri: 'file:///recording.m4a' }))
        expect(result.current.status).toBe('idle')
    })
})

describe('a dictation', () => {
    it('stays a question on the side when the side mode is left before it is sent', async () => {
        const dictation = { transcribe: jest.fn(async () => ' how far along? '), send: jest.fn(async () => {}) }
        const message = { keep: jest.fn() }
        const hook = await renderHook((current: VoiceSender) => useVoiceMessage(current), { initialProps: dictation as VoiceSender })
        await act(async () => {
            await hook.result.current.start()
        })
        await hook.rerender(message)
        await act(async () => {
            await hook.result.current.finish()
        })
        expect(dictation.send).toHaveBeenCalledWith('how far along?')
        expect(message.keep).not.toHaveBeenCalled()
    })
})

describe('a recording that reaches the length cap (RER-1485)', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    const message = () => ({ keep: jest.fn() })

    async function toTheCap(current: VoiceSender) {
        const hook = await renderHook(() => useVoiceMessage(current))
        await act(async () => {
            await hook.result.current.start()
        })
        mockElapsedMs = MAX_RECORDING_MS
        await act(async () => {
            jest.advanceTimersByTime(60)
        })
        return hook
    }

    it('stops recording and sends nothing on its own', async () => {
        const current = message()
        const { result } = await toTheCap(current)
        expect(result.current.status).toBe('held')
        expect(mockStop).toHaveBeenCalledTimes(1)
        expect(current.keep).not.toHaveBeenCalled()
        expect(deactivateKeepAwake).toHaveBeenCalled()
    })

    it('sends the whole recording once the person taps send', async () => {
        const current = message()
        const { result } = await toTheCap(current)
        await act(async () => {
            await result.current.finish()
        })
        expect(mockStop).toHaveBeenCalledTimes(1)
        expect(current.keep).toHaveBeenCalledTimes(1)
        expect(current.keep).toHaveBeenCalledWith(expect.objectContaining({ uri: 'file:///recording.m4a', durationMs: MAX_RECORDING_MS }))
        expect(result.current.status).toBe('idle')
    })

    it('leaves nothing behind once discarded', async () => {
        const current = message()
        const { result } = await toTheCap(current)
        await act(async () => {
            await result.current.discard()
        })
        expect(result.current.status).toBe('idle')
        expect(mockStop).toHaveBeenCalledTimes(1)
        expect(current.keep).not.toHaveBeenCalled()
    })

    it('waits the same way for an answer dictated to a question', async () => {
        const dictation = { transcribe: jest.fn(async () => 'my answer'), send: jest.fn(async () => {}) }
        const { result } = await toTheCap(dictation)
        expect(result.current.status).toBe('held')
        expect(dictation.send).not.toHaveBeenCalled()
        await act(async () => {
            await result.current.finish()
        })
        expect(dictation.send).toHaveBeenCalledWith('my answer')
    })
})
