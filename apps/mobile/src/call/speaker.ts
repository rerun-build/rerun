import { createAudioPlayer, type AudioPlayer, type AudioSource } from 'expo-audio'
import * as Speech from 'expo-speech'

// A player that ends lets go of the phone's audio session by default, which closes the microphone
// the call has just reopened: the caller's first word came back as a whole turn.
const KEEP_SESSION = { keepAudioSessionActive: true }
const CLIP_UPDATE_MS = 110
// A clip that never starts (the hub refused it, the network dropped) is said by the phone instead.
export const CLIP_STALL_MS = 4000
// This many sentences in a row the hub never read, and the rest of the call is the phone's: one alone is
// a passing cut, more is a hub that refuses the voice (older than the app, out of credit).
const CLIPS_LOST = 2
// An acknowledgement that never ends must not hold the answer behind it.
const ACK_STALL_MS = 3000
const VOICE_TIERS = ['premium', 'enhanced', 'compact']
const WAIT_SOUND = require('@/assets/sounds/call-wait-mellow.wav') as number

export type SpeakerSource = (sentence: string, previous: string | null) => AudioSource | null

// What a line tells the call while it speaks: a sentence starts (`words` of it lit so far), a word
// is said (how many), and every sentence queued has been said.
export type LineEvents = { onSaying: (sentence: string) => void; onWords: (count: number) => void; onIdle: () => void; onLevel: (level: number) => void }

// A clip loads while the one before it plays, and its player reports a failure once, never again: it is
// listened to from the start, or its turn would wait for a sound that cannot come.
type Clip = { sentence: string; player: AudioPlayer | null; failed: boolean; watch?: { remove: () => void } }

async function bestPhoneVoice(lang: string): Promise<string | undefined> {
    const voices = await Speech.getAvailableVoicesAsync().catch(() => [])
    const base = lang.slice(0, 2).toLowerCase()
    const rank = (voice: Speech.Voice) => {
        const tier = VOICE_TIERS.findIndex(name => voice.identifier.includes(`.${name}.`))
        return (tier === -1 ? 0 : (VOICE_TIERS.length - tier) * 2) + (voice.language.toLowerCase() === lang.toLowerCase() ? 1 : 0)
    }
    return voices.filter(voice => voice.language.toLowerCase().startsWith(base)).sort((a, b) => rank(b) - rank(a))[0]?.identifier
}

function wordCount(sentence: string): number {
    return sentence.split(/\s+/).filter(Boolean).length
}

// What the coworker says on one turn, a sentence at a time, in the order they came. Each sentence
// streams in as audio from the moment it is known, while the one before it plays. A held line (an
// answer asked for early) buffers and stays silent until the caller is really done.
export class Line {
    // Everything said or queued on this line: what the coworker's own voice coming back sounds like.
    said = ''
    private clips: Clip[] = []
    private playing = false
    private pending = 0
    private closed = false
    private previous: string | null = null
    private current: AudioPlayer | null = null
    // The Speaker's own player, reused by every turn: paused, never removed.
    private ack: AudioPlayer | null = null

    constructor(
        private readonly speaker: Speaker,
        private held: boolean,
        private readonly events: LineEvents,
    ) {}

    get idle(): boolean {
        return this.pending === 0 && !this.playing
    }

    get speaking(): boolean {
        return this.playing
    }

    say(sentence: string): void {
        if (this.closed) return
        this.pending += 1
        this.said += ` ${sentence}`
        const clip: Clip = { sentence, player: this.speaker.stream(sentence, this.previous), failed: false }
        clip.watch = clip.player?.addListener('playbackStatusUpdate', update => {
            if (update.error) clip.failed = true
        })
        this.clips.push(clip)
        this.previous = sentence
        this.next()
    }

    release(): void {
        this.held = false
        this.next()
    }

    // A short acknowledgement while the answer is not there yet: played only if the line is silent.
    acknowledge(ack: { text: string; player: AudioPlayer }): boolean {
        if (this.closed || this.held || this.playing || this.clips.length) return false
        this.playing = true
        this.ack = ack.player
        this.said += ` ${ack.text}`
        this.events.onSaying(ack.text)
        let over = false
        const finish = () => {
            if (over) return
            over = true
            clearTimeout(stall)
            status.remove()
            this.ack = null
            this.playing = false
            if (this.closed) return
            if (this.idle) this.events.onIdle()
            this.next()
        }
        // An acknowledgement still loading would start over the answer that comes after it.
        const stall = setTimeout(() => {
            if (this.ack === ack.player) ack.player.pause()
            finish()
        }, ACK_STALL_MS)
        const status = ack.player.addListener('playbackStatusUpdate', update => {
            if (update.playing) this.events.onLevel(0.3 + Math.random() * 0.4)
            if (update.didJustFinish) finish()
        })
        void ack.player
            .seekTo(0)
            .catch(() => {})
            .then(() => {
                if (this.ack === ack.player) ack.player.play()
            })
        return true
    }

    // Everything this line says or holds stops at once.
    close(): void {
        if (this.closed) return
        this.closed = true
        this.ack?.pause()
        this.ack = null
        this.clips.splice(0).forEach(clip => {
            clip.watch?.remove()
            clip.player?.remove()
        })
        this.current?.pause()
        this.current?.remove()
        this.current = null
        Speech.stop().catch(() => {})
    }

    private said1(): void {
        this.pending -= 1
        this.playing = false
        if (this.closed) return
        if (this.idle && this.clips.length === 0) this.events.onIdle()
        this.next()
    }

    private next(): void {
        if (this.playing || this.closed || this.held) return
        const clip = this.clips.shift()
        if (!clip) return
        this.playing = true
        clip.watch?.remove()
        if (clip.failed) this.speaker.clipLost()
        if (clip.player && !clip.failed && !this.speaker.hubLost) return this.play(clip.sentence, clip.player)
        clip.player?.remove()
        this.sayOnPhone(clip.sentence)
    }

    private play(sentence: string, player: AudioPlayer): void {
        this.current = player
        const words = wordCount(sentence)
        let over = false
        let started = false
        const release = () => {
            clearTimeout(stall)
            status.remove()
            player.remove()
            if (this.current === player) this.current = null
        }
        const neverStarted = () => {
            if (over || started) return
            over = true
            release()
            if (this.closed) return
            this.speaker.clipLost()
            this.sayOnPhone(sentence)
        }
        const stall = setTimeout(neverStarted, CLIP_STALL_MS)
        const status = player.addListener('playbackStatusUpdate', update => {
            if (this.closed || over) return
            if (update.error && !started) return neverStarted()
            if (update.playing && !started) {
                started = true
                clearTimeout(stall)
                this.speaker.clipStarted()
                this.events.onSaying(sentence)
            }
            if (update.playing) {
                this.events.onLevel(0.4 + Math.random() * 0.6)
                if (update.duration > 0) this.events.onWords(Math.min(words, Math.ceil((update.currentTime / update.duration) * words)))
            }
            if (update.didJustFinish) {
                over = true
                release()
                this.events.onWords(words)
                this.said1()
            }
        })
        player.play()
    }

    private sayOnPhone(sentence: string): void {
        let spoken = 0
        const done = () => this.said1()
        Speech.speak(sentence, {
            language: this.speaker.lang,
            voice: this.speaker.phoneVoice,
            onStart: () => {
                if (!this.closed) this.events.onSaying(sentence)
            },
            onBoundary: () => {
                if (this.closed) return
                spoken += 1
                this.events.onLevel(1)
                this.events.onWords(spoken)
            },
            onDone: done,
            onStopped: done,
            onError: done,
        })
    }
}

// The voice of a call: ElevenLabs through the hub when it has one, else the phone's own; the sound
// that hums while the coworker works; the acknowledgements said when the answer is slow to come.
export class Speaker {
    phoneVoice: string | undefined
    private waitSound: AudioPlayer | null = null
    private acks: { text: string; player: AudioPlayer }[] = []
    private ackCount = 0
    private lostInARow = 0

    constructor(
        readonly lang: string,
        private readonly source: SpeakerSource,
    ) {}

    async prepare(ackTexts: readonly string[]): Promise<void> {
        this.phoneVoice = await bestPhoneVoice(this.lang)
        this.waitSound = createAudioPlayer(WAIT_SOUND, KEEP_SESSION)
        this.waitSound.loop = true
        // Generated once, at the start of the call: one plays at once when an answer is slow.
        for (const text of ackTexts) {
            const source = this.source(text, null)
            if (source) this.acks.push({ text, player: createAudioPlayer(source, KEEP_SESSION) })
        }
    }

    get hubLost(): boolean {
        return this.lostInARow >= CLIPS_LOST
    }

    clipLost(): void {
        this.lostInARow += 1
    }

    clipStarted(): void {
        this.lostInARow = 0
    }

    stream(sentence: string, previous: string | null): AudioPlayer | null {
        if (this.hubLost) return null
        const source = this.source(sentence, previous)
        if (!source) return null
        try {
            return createAudioPlayer(source, { ...KEEP_SESSION, updateInterval: CLIP_UPDATE_MS })
        } catch {
            return null
        }
    }

    line(held: boolean, events: LineEvents): Line {
        return new Line(this, held, events)
    }

    nextAck(): { text: string; player: AudioPlayer } | null {
        if (this.hubLost || this.acks.length === 0) return null
        return this.acks[this.ackCount++ % this.acks.length]!
    }

    // A faint sound on a loop while the coworker works: the line is alive, nobody talks.
    waiting(on: boolean): void {
        if (!this.waitSound) return
        if (!on) return this.waitSound.pause()
        void this.waitSound
            .seekTo(0)
            .catch(() => {})
            .then(() => this.waitSound?.play())
    }

    dispose(): void {
        Speech.stop().catch(() => {})
        this.waitSound?.remove()
        this.waitSound = null
        this.acks.forEach(ack => ack.player.remove())
        this.acks = []
    }
}
