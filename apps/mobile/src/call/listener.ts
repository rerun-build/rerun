import { ExpoSpeechRecognitionModule, type ExpoSpeechRecognitionErrorEvent, type ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition'

const REOPEN_MIC_MS = 250
const MIC_FAILURES_BEFORE_LOST = 10
// A microphone may open, send some sound and fail on the route change that follows: it is back once it lasts.
const MIC_HOLDS_MS = 1000
const MIC_LEVEL_MS = 80
const MIC_LEVEL_MAX = 10
const FATAL_MIC_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'language-not-supported'])

export type ListenerEvents = {
    onTranscript: (transcript: string) => void
    // The microphone level, from 0 to 1, and whether it is a voice (VOICE_LEVEL and over).
    onLevel: (level: number, raw: number) => void
    // The recognizer closed on its own (a long silence, the end of what it may hear in one go).
    onClosed: () => void
    // The microphone keeps failing to open. It is still tried: a phone call that held it gives it back.
    onMicLost: () => void
    onMicBack: () => void
    onFailed: (message: string) => void
}

// The phone's speech recognition, open in continuous mode for the whole call. It hears the caller
// while the coworker talks too, so the caller can cut in; `wanted` says whether it should be open now.
export class Listener {
    private open = false
    private onDevice = false
    private failuresInARow = 0
    private soundSince: number | null = null
    private reopen: ReturnType<typeof setTimeout> | null = null
    private subscriptions: { remove: () => void }[] = []
    // Every failure of the microphone since the call started.
    micFailures = 0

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
            ExpoSpeechRecognitionModule.addListener('volumechange', this.onVolume),
        ]
        return true
    }

    // Opens the recognizer if the call wants it and it is not already.
    resume(): void {
        if (this.open || !this.wanted()) return
        this.open = true
        this.soundSince = null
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
        if (!transcript) return
        this.micHeld()
        this.events.onTranscript(transcript)
    }

    private onVolume = ({ value }: { value: number }) => {
        this.events.onLevel(Math.min(1, Math.max(0, value / MIC_LEVEL_MAX)), value)
        if (!this.open || this.failuresInARow === 0) return
        this.soundSince ??= Date.now()
        if (Date.now() - this.soundSince >= MIC_HOLDS_MS) this.micHeld()
    }

    private micHeld(): void {
        const wasLost = this.failuresInARow >= MIC_FAILURES_BEFORE_LOST
        this.failuresInARow = 0
        if (wasLost) this.events.onMicBack()
    }

    // `end` always comes last, after an abort too: it is where the recognizer reopens.
    private onEnd = () => {
        this.open = false
        this.events.onClosed()
        this.clearReopen()
        this.reopen = setTimeout(() => this.resume(), REOPEN_MIC_MS)
    }

    private onError = (event: ExpoSpeechRecognitionErrorEvent) => {
        if (event.error === 'audio-capture') {
            this.micFailures += 1
            this.failuresInARow += 1
            if (this.failuresInARow === MIC_FAILURES_BEFORE_LOST) this.events.onMicLost()
            return
        }
        if (event.error === 'aborted' || event.error === 'no-speech' || !FATAL_MIC_ERRORS.has(event.error)) return
        // The phone may lack the on-device model of this language: Apple's servers have it.
        if (this.onDevice) {
            this.onDevice = false
            return
        }
        this.events.onFailed(event.message || event.error)
    }
}
