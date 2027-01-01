'use client'

import { CALL_PICK_UP_MARKER, cutsIn, isHesitation, medianReplyMs, replyText, replyTo, speakablePieces, speaksOver, spokenText, takeSentences, type TurnWait } from '@rerun/contracts'

import type { SpeechEvents } from './speech-player'
import type { TurnRecorderEvents, Utterance } from './turn-recorder'

type WebCallPhase = 'ringing' | 'listening' | 'thinking' | 'speaking'

// Why the call cannot go on as it should, for the bar to say in the app's language.
export type WebCallProblem = 'microphoneBlocked' | 'transcriptionFailed' | 'sendFailed'

// `saying`: the sentence the coworker says now, `spokenWords` of it already said; `heard`: what the
// caller just said, once transcribed, until the answer to it is over; `level` (0 to 1): whoever talks.
export type WebCallState = { phase: WebCallPhase; saying: string; spokenWords: number; heard: string; muted: boolean; level: number; pickedUpAt: number | null; problem: WebCallProblem | null }

type StreamMessage = Parameters<typeof replyText>[0] & { role: string }

// What a call is made of, handed in so the session runs the same without a browser in its tests:
// the microphone, the transcription and the voice.
export type WebCallDeps = {
    recorder: (events: TurnRecorderEvents) => { start: () => Promise<boolean>; pause: () => void; resume: () => void; forget: () => void; dispose: () => void }
    transcribe: (utterance: Utterance, names: readonly string[]) => Promise<string>
    line: (events: SpeechEvents) => { say: (sentence: string) => void; close: () => void; readonly idle: boolean; readonly said: string }
}

// The conversation the call speaks in, handed to `start` so it can follow the chat's latest callbacks.
export type WebCallConversation = {
    // False when the conversation could not take the message yet (a reply still ends): sent again once free.
    send: (text: string) => boolean
    stop: () => void
    // The ones the transcription should expect, read at each thing said.
    names: () => readonly string[]
}

type Line = ReturnType<WebCallDeps['line']>
type Turn = { n: number; sent: string; heardAt: number | null; speechEndAt: number; waiting: boolean; sawBusy: boolean; streamDone: boolean; settled: boolean; offset: number; first: boolean; line: Line }

const PICK_UP_TURN = 0

// A voice call in the web app, turn by turn: the microphone hears a sentence, the hub transcribes it,
// the conversation's own chat answers, and the voice says the answer sentence by sentence as it streams.
// The phone's call does the same with its own recognizer (`apps/mobile/src/call/session.ts`).
export class WebCallSession {
    private state: WebCallState = { phase: 'ringing', saying: '', spokenWords: 0, heard: '', muted: false, level: 0, pickedUpAt: null, problem: null }
    private readonly listeners = new Set<() => void>()
    private recorder: ReturnType<WebCallDeps['recorder']> | null = null
    private turn: Turn | null = null
    private turnCount = PICK_UP_TURN
    // What the caller said over the greeting, their first turn once it is over.
    private overGreeting: { heard: string; endedAt: number } | null = null
    // When the greeting ended and what it said: its end may still come back through the speakers after it.
    private greeted = { at: 0, said: '' }
    private live = false
    private readonly waits: TurnWait[] = []
    private startedAt = Date.now()
    private conversation: WebCallConversation | null = null

    constructor(private readonly deps: WebCallDeps) {}

    subscribe = (listener: () => void) => {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }

    getSnapshot = () => this.state

    private set(patch: Partial<WebCallState>): void {
        this.state = { ...this.state, ...patch }
        this.listeners.forEach(listener => listener())
    }

    async start(conversation: WebCallConversation): Promise<void> {
        if (this.live) return
        this.live = true
        this.conversation = conversation
        this.startedAt = Date.now()
        const recorder = this.deps.recorder({ onLevel: this.onMicLevel, onUtterance: utterance => void this.onUtterance(utterance) })
        this.recorder = recorder
        if (!(await recorder.start())) return this.set({ problem: 'microphoneBlocked' })
        if (!this.live || this.recorder !== recorder) return
        // The coworker picks up before the caller says anything, as on the phone.
        this.beginTurn(CALL_PICK_UP_MARKER, Date.now())
    }

    summary(): { seconds: number; turns: number; medianReplyMs: number | null } {
        return { seconds: Math.round((Date.now() - (this.state.pickedUpAt ?? this.startedAt)) / 1000), turns: this.turnCount, medianReplyMs: medianReplyMs(this.waits) }
    }

    dispose(): void {
        if (!this.live) return
        this.live = false
        this.recorder?.dispose()
        this.recorder = null
        const turn = this.turn
        if (turn && !turn.settled) this.stopTurn(turn)
        this.turn = null
    }

    // A click on the coworker while it works or talks: it stops there and the caller has the floor.
    interrupt(): void {
        const turn = this.turn
        if (!turn || turn.settled || turn.n === PICK_UP_TURN) return
        this.stopTurn(turn)
        this.listen()
    }

    setMuted(muted: boolean): void {
        this.set({ muted })
        if (muted) {
            this.overGreeting = null
            this.recorder?.pause()
        } else this.recorder?.resume()
    }

    onStream(messages: readonly StreamMessage[], busy: boolean, error: Error | undefined): void {
        const turn = this.turn
        if (!turn || turn.settled) return
        if (turn.waiting) {
            if (busy) return
            turn.waiting = !this.conversation?.send(turn.sent)
            return
        }
        if (turn.streamDone) return
        if (busy) turn.sawBusy = true
        if (error) {
            this.stopTurn(turn)
            this.set({ problem: 'sendFailed' })
            return this.listen()
        }
        const reply = replyTo(messages, turn.sent)
        const text = reply ? replyText(reply) : ''
        if (reply && text.length >= turn.offset) {
            const { sentences, next } = takeSentences(text, turn.offset, turn.first)
            turn.offset = next
            if (sentences.length) turn.first = false
            sentences.flatMap(sentence => speakablePieces(sentence)).forEach(piece => turn.line.say(piece))
        }
        if (!turn.sawBusy || busy) return
        turn.streamDone = true
        speakablePieces(spokenText(text.slice(turn.offset))).forEach(piece => turn.line.say(piece))
        turn.offset = text.length
        this.listenOnceSaid(turn)
    }

    private beginTurn(sent: string, speechEndAt: number): void {
        const turn: Turn = { n: this.turnCount, sent, heardAt: null, speechEndAt, waiting: false, sawBusy: false, streamDone: false, settled: false, offset: 0, first: true, line: null as unknown as Line }
        turn.line = this.deps.line({
            onSaying: sentence => this.heardSaying(turn, sentence),
            onWords: count => {
                if (!turn.settled && count !== this.state.spokenWords) this.set({ spokenWords: count })
            },
            onLevel: level => {
                if (!turn.settled && this.state.phase === 'speaking') this.set({ level })
            },
            onIdle: () => this.onLineIdle(turn),
        })
        this.turn = turn
        if (turn.n !== PICK_UP_TURN) this.set({ phase: 'thinking', saying: '', spokenWords: 0, level: 0 })
        turn.waiting = !this.conversation?.send(sent)
    }

    private heardSaying(turn: Turn, sentence: string): void {
        if (turn.settled) return
        if (turn.heardAt === null) {
            turn.heardAt = Date.now()
            if (this.state.pickedUpAt === null) this.set({ pickedUpAt: turn.heardAt })
            if (turn.n !== PICK_UP_TURN) this.waits.push({ turn: turn.n, replyMs: turn.heardAt - turn.speechEndAt })
        }
        this.set({ phase: 'speaking', saying: sentence, spokenWords: 0 })
    }

    private onLineIdle(turn: Turn): void {
        if (turn.settled) return
        if (!turn.streamDone && this.state.phase === 'speaking') this.set({ phase: 'thinking', saying: '', spokenWords: 0, level: 0 })
        this.listenOnceSaid(turn)
    }

    private listenOnceSaid(turn: Turn): void {
        if (!turn.streamDone || !turn.line.idle || turn.settled) return
        turn.settled = true
        if (turn.n !== PICK_UP_TURN) return this.listen()
        this.greeted = { at: Date.now(), said: turn.line.said }
        if (this.overGreeting) return this.takeTurn(this.overGreeting.heard, this.overGreeting.endedAt)
        // Someone still talking over the end of the greeting is heard to the end of their sentence.
        this.set({ phase: 'listening', saying: '', spokenWords: 0, level: 0, heard: '' })
    }

    // The turn stops where it is: its voice goes quiet and its run is stopped.
    private stopTurn(turn: Turn): void {
        turn.settled = true
        turn.line.close()
        if (!turn.streamDone && !turn.waiting) this.conversation?.stop()
    }

    private listen(): void {
        if (!this.live) return
        // What the microphone heard while the coworker talked is dropped.
        this.recorder?.forget()
        this.set({ phase: 'listening', saying: '', spokenWords: 0, level: 0, heard: '' })
    }

    private answering(): boolean {
        return this.state.phase === 'thinking' || this.state.phase === 'speaking'
    }

    private onMicLevel = (level: number): void => {
        if (this.state.phase === 'listening' && !this.state.muted) this.set({ level })
    }

    private async onUtterance(utterance: Utterance): Promise<void> {
        if (!this.live || this.state.muted || this.state.phase === 'ringing') return
        const endedAt = Date.now()
        const cuttingIn = this.answering()
        const turn = this.turn
        if (!cuttingIn) this.set({ phase: 'thinking', level: 0 })
        let heard: string
        try {
            heard = (await this.deps.transcribe(utterance, this.conversation?.names() ?? [])).trim()
        } catch {
            if (!cuttingIn && this.live) this.set({ problem: 'transcriptionFailed', phase: 'listening' })
            return
        }
        if (!this.live) return
        const begunOverGreeting = utterance.startedAt < this.greeted.at
        if (turn?.n === PICK_UP_TURN && (!turn.settled || begunOverGreeting)) {
            if (this.turn !== turn) return
            const kept = speaksOver(heard, turn.line.said)
            if (turn.settled) return kept ? this.takeTurn(heard, endedAt) : this.set({ phase: 'listening' })
            if (kept && !this.state.muted) this.overGreeting = { heard: [this.overGreeting?.heard, heard].filter(Boolean).join(' '), endedAt }
            return
        }
        if (cuttingIn) {
            // Only words of the caller stop the answer, never its own voice coming back from the speakers.
            if (this.turn !== turn || !turn || turn.settled || !cutsIn(heard, begunOverGreeting ? `${this.greeted.said} ${turn.line.said}` : turn.line.said)) return
            this.stopTurn(turn)
        } else if (isHesitation(heard)) {
            return this.set({ phase: 'listening' })
        }
        this.takeTurn(heard, endedAt)
    }

    private takeTurn(heard: string, endedAt: number): void {
        this.overGreeting = null
        this.turnCount += 1
        this.set({ heard, problem: null })
        this.beginTurn(heard, endedAt)
    }
}
