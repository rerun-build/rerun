import { act, renderHook } from '@testing-library/react-native'
import { requestRecordingPermissionsAsync } from 'expo-audio'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'

import { useVoiceMessage } from './useVoiceMessage'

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
