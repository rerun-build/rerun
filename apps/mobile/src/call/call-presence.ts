import { requireOptionalNativeModule } from 'expo'

type CallAudioModule = { start(): Promise<boolean>; stop(): Promise<void> }

// Android only, and only in a binary built with it: null on iOS and in an older build. iOS cancels
// the echo through the recognizer's voice processing.
const CallAudio = requireOptionalNativeModule<CallAudioModule>('CallAudio')

// The phone in communication mode for the whole call: the coworker's voice is taken out of the microphone.
export function startCallAudio(): void {
    CallAudio?.start().catch(error => console.warn('[call] communication mode not set', error))
}

export function stopCallAudio(): void {
    CallAudio?.stop().catch(error => console.warn('[call] communication mode not undone', error))
}
