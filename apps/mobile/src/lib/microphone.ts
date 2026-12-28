import { Platform } from 'react-native'

import { storedChoice } from '@/lib/stored-choice'

// The microphone a voice message records from, by its `microphoneKey`: none chosen is the one the phone
// routes to (AirPods, a headset, the built-in one). Kept on the phone, like the web keeps it on each
// computer. Read once, on the first voice message or the first look at the Preferences.
const microphone = storedChoice<string | null>('rerun.microphone', stored => stored || null)

export const loadMicrophone = microphone.load
export const chooseMicrophone = microphone.choose
export const useMicrophoneChoice = microphone.useChoice

type Input = { uid: string; name: string; type: string }
type InputPicker = { getAvailableInputs(): Input[]; setInput(uid: string): void }

// Android numbers an input again each time it connects: there it is known by its kind and its name.
export function microphoneKey(input: Input): string {
    return Platform.OS === 'android' ? `${input.type}:${input.name}` : input.uid
}

/** One entry per key: Android lists each built-in microphone of the phone under the phone's name. */
export function distinctMicrophones<T extends Input>(inputs: T[]): T[] {
    const seen = new Set<string>()
    return inputs.filter(input => {
        const key = microphoneKey(input)
        if (seen.has(key)) return false
        seen.add(key)
        return true
    })
}

let takesInProgress = 0

/** Whether a voice message holds the microphone right now. */
export function microphoneInUse(): boolean {
    return takesInProgress > 0
}

// On Android a Bluetooth headset is reached through its call link, which stays up until it is let go:
// pointing at the built-in microphone does it, once the recorder has stopped.
function letGoOfBluetooth(recorder: InputPicker) {
    try {
        const builtIn = recorder.getAvailableInputs().find(input => input.type === 'MicrophoneBuiltIn')
        if (builtIn) recorder.setInput(builtIn.uid)
    } catch {
        return
    }
}

async function pickChosen(recorder: InputPicker): Promise<Input | null> {
    const key = await loadMicrophone()
    if (!key) return null
    try {
        const chosen = recorder.getAvailableInputs().find(input => microphoneKey(input) === key)
        if (!chosen) return null
        recorder.setInput(chosen.uid)
        return chosen
    } catch {
        return null
    }
}

/**
 * Points a prepared recorder at the chosen microphone for one take. One that is gone, or a phone that
 * cannot pick, keeps the default. The returned release is called once the recorder has stopped.
 */
export async function takeMicrophone(recorder: InputPicker): Promise<() => void> {
    takesInProgress++
    let released = false
    const picked = await pickChosen(recorder)
    return () => {
        if (released) return
        released = true
        takesInProgress--
        if (picked?.type === 'BluetoothSCO') letGoOfBluetooth(recorder)
    }
}
