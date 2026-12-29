'use client'

import { bestEffort, hubPath, mobileApi, type CallVoice, type SpeakReason } from '@rerun/contracts'

// A sentence the hub's voice has not started after this long (a refusal, the network) is said by the
// browser's own voice instead, as the phone does.
const CLIP_STALL_MS = 4000
// Sentences asked for ahead of the one playing, so each starts as the one before it ends, without
// holding more of the hub's few places at ElevenLabs than a reading needs.
const CLIPS_AHEAD = 2
// What the hub's voice reads in a second, to light the words of a sentence still streaming in.
const CHARS_PER_SECOND = 15
const LEVEL_EVERY_MS = 90

// What a line tells whoever shows it: a sentence starts, `count` of its words are said, how loud the
// voice is (0 to 1), everything queued has been said, and the line was closed, by its owner or by
// another voice of the page.
export type SpeechEvents = { onSaying?: (sentence: string) => void; onWords?: (count: number) => void; onLevel?: (level: number) => void; onIdle?: () => void; onClose?: () => void }

// How a line speaks: the hub's voice (`voice`, null for none in this language), signed by a call's
// token when it has one, or the browser's own. `reason` counts what the voice costs.
export type SpeechVoice = { voice: CallVoice | null; lang: string; reason: SpeakReason; token?: string | null }

type Clip = { sentence: string; previous: string | null; audio: HTMLAudioElement | null }

// Set once the hub said it has no voice (501): every line of the page then speaks with the browser's.
let hubVoiceMissing = false
// One voice at a time in the page: a line that starts silences the one before it.
const speaking: { line: SpeechLine | null } = { line: null }
let context: AudioContext | null = null

function wordsOf(sentence: string): number {
    return sentence.split(' ').filter(Boolean).length
}

// How loud an element plays, read through the page's audio graph. Null while that graph is not
// allowed to run (no click on the page yet): the element then plays on its own, unmeasured.
function meterOf(audio: HTMLAudioElement): (() => number) | null {
    try {
        context ??= new AudioContext()
    } catch {
        return null
    }
    if (context.state !== 'running') {
        bestEffort(context.resume(), 'audio context not resumed')
        return null
    }
    const analyser = context.createAnalyser()
    analyser.fftSize = 256
    context.createMediaElementSource(audio).connect(analyser)
    analyser.connect(context.destination)
    const samples = new Uint8Array(analyser.fftSize)
    return () => {
        analyser.getByteTimeDomainData(samples)
        let sum = 0
        for (const sample of samples) sum += ((sample - 128) / 128) ** 2
        return Math.min(1, Math.sqrt(sum / samples.length) * 4)
    }
}

// Sentences said one after the other as they come: each one streams from the hub while the one
// before it plays, or is said by the browser when the hub has no voice for it.
export class SpeechLine {
    // Everything said or queued on this line: what its own voice sounds like coming back.
    said = ''
    private readonly queue: Clip[] = []
    private playing = false
    private closed = false
    private previous: string | null = null
    private stop: (() => void) | null = null

    constructor(
        private readonly how: SpeechVoice,
        private readonly events: SpeechEvents = {}
    ) {
        speaking.line?.close()
        speaking.line = this
    }

    get idle(): boolean {
        return !this.playing && this.queue.length === 0
    }

    get open(): boolean {
        return !this.closed
    }

    say(sentence: string): void {
        if (this.closed || !sentence.trim()) return
        this.said = this.said ? `${this.said} ${sentence}` : sentence
        this.queue.push({ sentence, previous: this.previous, audio: null })
        this.previous = sentence
        this.next()
        if (this.playing) this.preload()
    }

    // Everything this line says or holds stops at once.
    close(): void {
        if (this.closed) return
        this.closed = true
        this.stop?.()
        this.stop = null
        for (const clip of this.queue.splice(0)) clip.audio?.removeAttribute('src')
        if (speaking.line === this) speaking.line = null
        this.events.onLevel?.(0)
        this.events.onClose?.()
    }

    private urlOf(clip: Clip, voice: CallVoice): string {
        return hubPath(mobileApi.speakSentence, {}, { token: this.how.token ?? undefined, text: clip.sentence, voice: voice.id, lang: this.how.lang, prev: clip.previous ?? undefined, src: this.how.reason })
    }

    private hubVoice(): CallVoice | null {
        return hubVoiceMissing ? null : this.how.voice
    }

    private preload(): void {
        const voice = this.hubVoice()
        if (!voice) return
        for (const clip of this.queue.slice(0, CLIPS_AHEAD)) {
            if (clip.audio) continue
            clip.audio = new Audio(this.urlOf(clip, voice))
            clip.audio.preload = 'auto'
        }
    }

    private next(): void {
        if (this.playing || this.closed) return
        const clip = this.queue.shift()
        if (!clip) return
        this.playing = true
        this.preload()
        this.events.onSaying?.(clip.sentence)
        this.events.onWords?.(0)
        const voice = this.hubVoice()
        if (voice) this.playClip(clip, voice)
        else this.speakInBrowser(clip.sentence)
    }

    private said1(): void {
        this.stop = null
        this.playing = false
        this.events.onLevel?.(0)
        if (this.closed) return
        if (this.queue.length === 0) this.events.onIdle?.()
        this.next()
    }

    private playClip(clip: Clip, voice: CallVoice): void {
        const audio = clip.audio ?? new Audio(this.urlOf(clip, voice))
        const words = wordsOf(clip.sentence)
        const meter = meterOf(audio)
        let started = false
        let over = false
        let levels: ReturnType<typeof setInterval> | null = null
        const finish = (inBrowser: boolean) => {
            if (over) return
            over = true
            clearTimeout(stall)
            if (levels) clearInterval(levels)
            audio.onplaying = audio.onended = audio.onerror = audio.ontimeupdate = null
            audio.pause()
            audio.removeAttribute('src')
            if (inBrowser && !this.closed) this.speakInBrowser(clip.sentence)
            else this.said1()
        }
        const stall = setTimeout(() => {
            if (!started) finish(true)
        }, CLIP_STALL_MS)
        audio.onplaying = () => {
            started = true
            levels ??= setInterval(() => this.events.onLevel?.(meter ? meter() : 0.35 + Math.random() * 0.35), LEVEL_EVERY_MS)
        }
        audio.ontimeupdate = () => {
            const length = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : clip.sentence.length / CHARS_PER_SECOND
            this.events.onWords?.(Math.min(words, Math.ceil((audio.currentTime / length) * words)))
        }
        audio.onended = () => {
            this.events.onWords?.(words)
            finish(false)
        }
        audio.onerror = () => {
            audio.onerror = null
            void this.checkHub(audio.src).then(() => finish(true))
        }
        this.stop = () => finish(false)
        audio.play().catch(() => finish(true))
    }

    // A sentence the hub refused: a 501 means it holds no voice at all, and the page stops asking.
    private async checkHub(url: string): Promise<void> {
        if (!url || hubVoiceMissing) return
        const res = await fetch(url).catch(() => null)
        if (res?.status === 501) hubVoiceMissing = true
        await res?.body?.cancel().catch(() => {})
    }

    private speakInBrowser(sentence: string): void {
        if (typeof speechSynthesis === 'undefined') return this.said1()
        const utterance = new SpeechSynthesisUtterance(sentence)
        utterance.lang = this.how.lang
        let count = 0
        let over = false
        const finish = () => {
            if (over) return
            over = true
            clearTimeout(guard)
            clearInterval(levels)
            utterance.onend = utterance.onerror = utterance.onboundary = null
            this.events.onWords?.(wordsOf(sentence))
            this.said1()
        }
        utterance.onboundary = event => {
            if (event.name === 'word') this.events.onWords?.(++count)
        }
        utterance.onend = finish
        utterance.onerror = finish
        // A browser with no voice for the language never ends the utterance.
        const guard = setTimeout(finish, (sentence.length / CHARS_PER_SECOND) * 1000 * 2 + 2000)
        const levels = setInterval(() => this.events.onLevel?.(0.35 + Math.random() * 0.35), LEVEL_EVERY_MS)
        this.stop = () => {
            speechSynthesis.cancel()
            finish()
        }
        speechSynthesis.speak(utterance)
    }
}
