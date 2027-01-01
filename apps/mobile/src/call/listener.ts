import { ExpoSpeechRecognitionModule, type ExpoSpeechRecognitionErrorEvent, type ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition'

const REOPEN_MIC_MS = 250
const MIC_LEVEL_MS = 80
const MIC_LEVEL_MAX = 10
const FATAL_MIC_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'language-not-supported'])

export type ListenerEvents = {
    onTranscript: (transcript: string) => void
    // The microphone level, from 0 to 1, and whether it is a voice (VOICE_LEVEL and over).
    onLevel: (level: number, raw: number) => void
    // The recognizer closed on its own (a long silence, the end of what it may hear in one go).
    onClosed: () => void
    onFailed: (message: string) => void
}

// The phone's speech recognition, open in continuous mode for the whole call. It hears the caller
// while the coworker talks too, so the caller can cut in; `wanted` says whether it should be open now.
export class Listener {
    private open = false
    private onDevice = false
    private reopen: ReturnType<typeof setTimeout> | null = null
    private subscriptions: { remove: () => void }[] = []

    constructor(
        private readonly lang: string,
        private readonly events: ListenerEvents,
        private readonly wanted: () => boolean,
        // Read each time the recognizer opens: the names it should expect to hear.
        private readonly names: () => readonly string[],
    ) {}

    async start(): Promise<boolean> {
        const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync().catch(() => null)
        if (!permission?.granted) return false
        this.onDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()
        this.subscriptions = [
            ExpoSpeechRecognitionModule.addListener('result', this.onResult),
            ExpoSpeechRecognitionModule.addListener('end', this.onEnd),
            ExpoSpeechRecognitionModule.addListener('error', this.onError),
            ExpoSpeechRecognitionModule.addListener('volumechange', event => this.events.onLevel(Math.min(1, Math.max(0, event.value / MIC_LEVEL_MAX)), event.value)),
        ]
        return true
    }

    // Opens the recognizer if the call wants it and it is not already.
    resume(): void {
        if (this.open || !this.wanted()) return
        this.open = true
        ExpoSpeechRecognitionModule.start({
            lang: this.lang,
            interimResults: true,
            continuous: true,
            maxAlternatives: 1,
            addsPunctuation: true,
            contextualStrings: [...this.names()],
            requiresOnDeviceRecognition: this.onDevice,
            volumeChangeEventOptions: { enabled: true, intervalMillis: MIC_LEVEL_MS },
            // Voice processing takes the coworker's voice out of the microphone, so the caller can talk
            // over it; the recognizer's own `measurement` mode would also play the answer faintly.
            iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth'], mode: 'voiceChat' },
            iosVoiceProcessingEnabled: true,
        })
    }

    // Drops what was heard so far: the recognizer closes, and reopens on a fresh transcript.
    restart(): void {
        if (this.open) ExpoSpeechRecognitionModule.abort()
        else this.resume()
    }

    pause(): void {
        this.clearReopen()
        if (this.open) ExpoSpeechRecognitionModule.abort()
    }

    dispose(): void {
        this.clearReopen()
        this.subscriptions.forEach(subscription => subscription.remove())
        this.subscriptions = []
        if (this.open) ExpoSpeechRecognitionModule.abort()
        this.open = false
    }

    private clearReopen(): void {
        if (this.reopen) clearTimeout(this.reopen)
        this.reopen = null
    }

    private onResult = (event: ExpoSpeechRecognitionResultEvent) => {
        const transcript = event.results[0]?.transcript ?? ''
        if (transcript) this.events.onTranscript(transcript)
    }

    // `end` always comes last, after an abort too: it is where the recognizer reopens.
    private onEnd = () => {
        this.open = false
        this.events.onClosed()
        this.clearReopen()
        this.reopen = setTimeout(() => this.resume(), REOPEN_MIC_MS)
    }

    private onError = (event: ExpoSpeechRecognitionErrorEvent) => {
        if (event.error === 'aborted' || event.error === 'no-speech' || !FATAL_MIC_ERRORS.has(event.error)) return
        // The phone may lack the on-device model of this language: Apple's servers have it.
        if (this.onDevice) {
            this.onDevice = false
            return
        }
        this.events.onFailed(event.message || event.error)
    }
}
