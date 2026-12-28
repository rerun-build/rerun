import { bestEffort } from '@rerun/contracts'
import { RecordingPresets, setAudioModeAsync, useAudioRecorder, type RecordingInput } from 'expo-audio'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { AppState, Platform } from 'react-native'

import { readCalls } from '@/call/active-call'
import { distinctMicrophones, microphoneInUse } from '@/lib/microphone'

const sameInputs = (a: RecordingInput[], b: RecordingInput[]) => a.length === b.length && a.every((input, index) => input.uid === b[index].uid && input.name === b[index].name)

// A call or a voice message already keeps the session recording: the mode is left alone, or it would stop them.
const recordingElsewhere = () => microphoneInUse() || readCalls().placed !== null

// The microphones the phone can record from, read each time the Preferences show and the app comes back,
// as AirPods connect at any time. iOS lists the external ones only while its audio session may record:
// the category is switched for the reading, without activating the session, so music in another app goes on.
export function useMicrophoneInputs(): RecordingInput[] {
    const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
    const [inputs, setInputs] = useState<RecordingInput[]>([])

    useFocusEffect(
        useCallback(() => {
            let live = true
            let readings = Promise.resolve()
            const read = async () => {
                const switchMode = Platform.OS === 'ios' && !recordingElsewhere()
                if (switchMode) await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'mixWithOthers' })
                try {
                    const found = distinctMicrophones(recorder.getAvailableInputs())
                    if (live) setInputs(shown => (sameInputs(shown, found) ? shown : found))
                } finally {
                    if (switchMode && !recordingElsewhere()) await setAudioModeAsync({ allowsRecording: false })
                }
            }
            const readAgain = () => {
                readings = readings.then(read, read)
                bestEffort(readings, 'mobile.microphone.inputs')
            }
            readAgain()
            const subscription = AppState.addEventListener('change', state => state === 'active' && readAgain())
            return () => {
                live = false
                subscription.remove()
            }
        }, [recorder]),
    )

    return inputs
}
