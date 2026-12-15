import { requireOptionalNativeModule } from 'expo'
import { Platform } from 'react-native'

import CallActivity from './CallActivity'
import { CALL_END_LINK } from './call-control'

type CallAudioModule = { start(): Promise<boolean>; stop(): Promise<void> }
type OngoingCall = { name: string; text: string; endLabel: string; endUrl: string; since: number; channel: string }
type CallServiceModule = { start(call: OngoingCall): Promise<void>; stop(): Promise<void> }

// Android only, and only in a binary built with them: null on iOS and in an older build. iOS cancels
// the echo through the recognizer's voice processing and keeps the call alive with its `audio`
// background mode.
const CallAudio = requireOptionalNativeModule<CallAudioModule>('CallAudio')
const CallService = requireOptionalNativeModule<CallServiceModule>('CallService')

export type CallPresence = { name: string; since: number; text: string; endLabel: string; channel: string }

// The phone in communication mode for the whole call: the coworker's voice is taken out of the microphone.
export function startCallAudio(): void {
    CallAudio?.start().catch(error => console.warn('[call] communication mode not set', error))
}

export function stopCallAudio(): void {
    CallAudio?.stop().catch(error => console.warn('[call] communication mode not undone', error))
}

// The call outside the app once it is picked up: a Live Activity on iOS (lock screen, Dynamic Island),
// an ongoing notification of a microphone service on Android. Both carry an End button.
export function showCallPresence(call: CallPresence): void {
    try {
        if (Platform.OS === 'ios' && CallActivity) CallActivity.start({ name: call.name, since: new Date(call.since).toISOString(), endLabel: call.endLabel, endUrl: CALL_END_LINK }, 'rerun://')
        if (Platform.OS === 'android') CallService?.start({ ...call, endUrl: CALL_END_LINK }).catch(error => console.warn('[call] service not started', error))
    } catch (error) {
        // Live Activities turned off in Settings: the call goes on, without its banner.
        console.warn('[call] activity not started', error)
    }
}

export function endCallPresence(): void {
    try {
        if (Platform.OS === 'ios' && CallActivity) void Promise.all(CallActivity.getInstances().map(instance => instance.end('immediate'))).catch(error => console.warn('[call] activity not ended', error))
        if (Platform.OS === 'android') CallService?.stop().catch(error => console.warn('[call] service not stopped', error))
    } catch (error) {
        console.warn('[call] activity not ended', error)
    }
}
