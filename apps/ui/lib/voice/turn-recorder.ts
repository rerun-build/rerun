'use client'

import { bestEffort, MAX_RECORDING_MS, TURN_SILENCE_MS } from '@rerun/contracts'

import { isMissingMicrophone, microphoneAudio } from './microphone'
import { pickRecordingFormat, RECORDING_BITS_PER_SECOND, type RecordingFormat } from './recording'

// How often the microphone is read, and the level (0 to 1) above which someone is talking.
const SAMPLE_MS = 50
// The most sound an analyser keeps, 0.7 s at 48 kHz: a word said while the page stood still is read after.
const KEPT_SAMPLES = 32_768
const VOICE_LEVEL = 0.12
// A voice shorter than this is a click or a key. A brisk "Oui" or "Stop" lasts 150 to 250 ms.
const MIN_VOICE_MS = 120
// While nobody talks, the recording starts over this often, so a sentence keeps only a little of the
// silence before it and never loses its first syllable to the time a recorder takes to start.
const IDLE_RESTART_MS = 4000

// `startedAt`: when its voice was first heard.
export type Utterance = { blob: Blob; format: string; startedAt: number }

// What the microphone hears, for a call: how loud it is all along, and each thing said once a silence
// ends it, as a recording to transcribe.
export type TurnRecorderEvents = { onLevel: (level: number) => void; onUtterance: (utterance: Utterance) => void }

type Take = { recorder: MediaRecorder; chunks: Blob[]; startedAt: number }

function loudness(samples: Uint8Array): number {
    let sum = 0
    for (const sample of samples) sum += ((sample - 128) / 128) ** 2
    return Math.min(1, Math.sqrt(sum / samples.length) * 4)
}

export class TurnRecorder {
    private stream: MediaStream | null = null
    private context: AudioContext | null = null
    private sampler: ReturnType<typeof setInterval> | null = null
    private format: RecordingFormat | null = null
    private take: Take | null = null
    private voiceSince: number | null = null
    private lastVoiceAt = 0
    private heard = false
    private paused = false
    private disposed = false

    constructor(
        private readonly deviceId: string | null,
        private readonly events: TurnRecorderEvents
    ) {}

    // False when the microphone was refused or there is none, or this browser cannot record.
    async start(): Promise<boolean> {
        this.format = pickRecordingFormat()
        if (!this.format || !navigator.mediaDevices?.getUserMedia) return false
        try {
            this.stream = await navigator.mediaDevices.getUserMedia({ audio: microphoneAudio(this.deviceId) })
        } catch (err) {
            if (!this.deviceId || !isMissingMicrophone(err)) return false
            // The microphone chosen in the settings is no longer plugged in: the system's own then.
            this.stream = await navigator.mediaDevices.getUserMedia({ audio: microphoneAudio(null) }).catch(() => null)
            if (!this.stream) return false
        }
        if (this.disposed) {
            this.stopStream()
            return false
        }
        this.context = new AudioContext()
        const analyser = this.context.createAnalyser()
        analyser.fftSize = KEPT_SAMPLES
        this.context.createMediaStreamSource(this.stream).connect(analyser)
        const samples = new Uint8Array(KEPT_SAMPLES)
        const perRead = Math.round((this.context.sampleRate * SAMPLE_MS) / 1000)
        let readAt = Date.now()
        this.sampler = setInterval(() => {
            const now = Date.now()
            const reads = Math.min(Math.floor(KEPT_SAMPLES / perRead), Math.max(1, Math.round((now - readAt) / SAMPLE_MS)))
            readAt = now
            analyser.getByteTimeDomainData(samples)
            for (let ago = reads - 1; ago >= 0; ago--) {
                const end = KEPT_SAMPLES - ago * perRead
                this.onSample(loudness(samples.subarray(end - perRead, end)), now - ago * SAMPLE_MS)
            }
            this.restartIdleTake(now)
        }, SAMPLE_MS)
        this.newTake()
        return true
    }

    // Muted, the microphone stays open but nothing it hears counts.
    pause(): void {
        this.paused = true
        this.forget()
        this.events.onLevel(0)
    }

    resume(): void {
        this.paused = false
    }

    // What was heard so far is dropped, and the next sentence starts from here.
    forget(): void {
        this.heard = false
        this.voiceSince = null
        this.newTake()
    }

    dispose(): void {
        this.disposed = true
        if (this.sampler) clearInterval(this.sampler)
        this.sampler = null
        this.dropTake()
        this.stopStream()
        if (this.context) bestEffort(this.context.close(), 'microphone audio context not closed')
        this.context = null
    }

    private stopStream(): void {
        for (const track of this.stream?.getTracks() ?? []) track.stop()
        this.stream = null
    }

    private onSample(level: number, now: number): void {
        if (this.paused || this.disposed) return
        this.events.onLevel(level)
        if (level >= VOICE_LEVEL) {
            this.voiceSince ??= now
            this.lastVoiceAt = now
            if (now - this.voiceSince >= MIN_VOICE_MS) this.heard = true
        } else if (!this.heard) this.voiceSince = null
        const take = this.take
        if (take && this.heard && (now - this.lastVoiceAt >= TURN_SILENCE_MS || now - take.startedAt >= MAX_RECORDING_MS)) this.endUtterance()
    }

    // Only once everything read is known to be silence: it may hold a word the recording still has to keep.
    private restartIdleTake(now: number): void {
        if (this.take && !this.heard && this.voiceSince === null && now - this.take.startedAt >= IDLE_RESTART_MS) this.newTake()
    }

    private endUtterance(): void {
        const take = this.take
        const format = this.format
        const startedAt = this.voiceSince ?? this.lastVoiceAt
        this.heard = false
        this.voiceSince = null
        this.take = null
        this.newTake()
        if (!take || !format) return
        take.recorder.onstop = () => {
            const blob = new Blob(take.chunks, { type: format.mimeType })
            if (blob.size > 0 && !this.disposed) this.events.onUtterance({ blob, format: format.transcriptionFormat, startedAt })
        }
        take.recorder.stop()
    }

    private newTake(): void {
        this.dropTake()
        if (!this.stream || !this.format || this.disposed) return
        const recorder = new MediaRecorder(this.stream, { mimeType: this.format.mimeType, audioBitsPerSecond: RECORDING_BITS_PER_SECOND })
        const take: Take = { recorder, chunks: [], startedAt: Date.now() }
        recorder.ondataavailable = event => {
            if (event.data.size > 0) take.chunks.push(event.data)
        }
        recorder.start()
        this.take = take
    }

    private dropTake(): void {
        const take = this.take
        this.take = null
        if (!take) return
        take.recorder.ondataavailable = null
        take.recorder.onstop = null
        if (take.recorder.state !== 'inactive') take.recorder.stop()
    }
}
