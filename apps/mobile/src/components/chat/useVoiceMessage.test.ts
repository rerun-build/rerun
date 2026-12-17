import { act, renderHook } from '@testing-library/react-native'
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { Platform } from 'react-native'

import { useVoiceMessage, type VoiceSender } from './useVoiceMessage'

jest.mock('expo-keep-awake', () => ({
    activateKeepAwakeAsync: jest.fn(async () => {}),
    deactivateKeepAwake: jest.fn(async () => {}),
}))

const sender = { transcribe: jest.fn(async () => 'hello'), send: jest.fn(async () => {}) }

beforeEach(() => jest.clearAllMocks())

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

describe('a dictation', () => {
    it('stays a question on the side when the side mode is left before it is sent', async () => {
        const dictation = { transcribe: jest.fn(async () => ' how far along? '), send: jest.fn(async () => {}) }
        const message = { upload: jest.fn(async () => 'chat/voice.m4a'), transcribe: jest.fn(async () => 'how far along?'), send: jest.fn(async () => {}) }
        const hook = await renderHook((current: VoiceSender) => useVoiceMessage(current), { initialProps: dictation as VoiceSender })
        await act(async () => {
            await hook.result.current.start()
        })
        await hook.rerender(message)
        await act(async () => {
            await hook.result.current.finish()
        })
        expect(dictation.send).toHaveBeenCalledWith('how far along?')
        expect(message.upload).not.toHaveBeenCalled()
        expect(message.send).not.toHaveBeenCalled()
    })
})
