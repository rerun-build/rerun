import { CALL_PICK_UP_MARKER, cutsIn, EARLY_SILENCE_MS, isHesitation, lastActivityAt, lettersOf, medianReplyMs, replyText, replyTo, sendsEarly, silenceAfter, speakablePieces, speaksOver, spokenText, takeSentences, VOICE_LEVEL, type TurnWait } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { setAudioModeAsync } from 'expo-audio'

import * as Haptics from '@/lib/haptics'

import type { CallPhase } from './call-phase'
import { Listener } from './listener'
import { liveToolOf, type LiveTool } from './reply'
import { Speaker, type Line, type SpeakerSource } from './speaker'

// Why the call could not go on, for the screen to say in the app's language.
type CallProblem = 'microphoneBlocked' | 'recognitionFailed' | 'stillAnswering' | 'sendFailed'

// `saying`: the sentence the coworker says now, `spokenWords` of it already said.
export type CallState = { phase: CallPhase; heard: string; saying: string; spokenWords: number; tool: LiveTool | null; problem: CallProblem | null; pickedUpAt: number | null; muted: boolean }

// `hanging` and `acks` are the app language's words that call for more and its short acknowledgements.
export type CallDeps = { lang: string; hanging: ReadonlySet<string>; acks: readonly string[] }

// What the call reaches out to, handed again on every render of its screen: `send` and `stop` drive
// its conversation, `speech` is where a sentence is read out loud (null: the phone's own voice), `names`
// are the ones the microphone should expect.
export type CallLinks = { send: (text: string) => void; stop: () => void; speech: SpeakerSource; names: readonly string[] }

// A short spoken acknowledgement when the first sentence of the answer is not there yet.
const ACK_DELAY_MS = 600
const PICK_UP_TURN = 0
// Words of the greeting heard this soon after it are its own voice coming back: nobody answers that fast.
const GREETING_ECHO_MS = 800

// `after`: the last message of the conversation when the turn left. Its answer comes past it.
type Turn = { n: number; heard: string; sent: string; after: string | undefined; speechEndAt: number; line: Line; held: boolean; sawBusy: boolean; streamDone: boolean; settled: boolean; offset: number; firstSentence: boolean; heardAt: number | null }

// A phone call with a coworker, turn by turn: the phone's recognizer hears, the conversation's own
// chat answers, the voice says the answer sentence by sentence as it streams.
export class CallSession {
    private state: CallState = { phase: 'ringing', heard: '', saying: '', spokenWords: 0, tool: null, problem: null, pickedUpAt: null, muted: false }
    private readonly listeners = new Set<() => void>()
    private readonly speaker: Speaker
    private readonly listener: Listener
    private live = false
    private turn: Turn | null = null
    private turnCount = PICK_UP_TURN
    private lastMessageId: string | undefined
    private heardLetters = ''
    // What the caller said over the greeting, and the letters heard then that are left out: what was said
    // while it rang, which the greeting answers, and the greeting itself coming back.
    private overGreeting = ''
    private leftOutLetters = ''
    // Set when the microphone stayed open past the greeting: when it ended, and what it said.
    private greeted = { at: 0, said: '' }
    private lastWordAt = 0
    private lastVoiceAt = 0
    private silenceTimer: ReturnType<typeof setTimeout> | null = null
    private earlyTimer: ReturnType<typeof setTimeout> | null = null
    private ackTimer: ReturnType<typeof setTimeout> | null = null
    private levelListener: ((level: number) => void) | null = null
    private readonly waits: TurnWait[] = []
    private startedAt = Date.now()
    private links: CallLinks = { send: () => {}, stop: () => {}, speech: () => null, names: [] }

    constructor(private readonly deps: CallDeps) {
        this.speaker = new Speaker(deps.lang, (text, previous) => this.links.speech(text, previous))
        this.listener = new Listener(deps.lang, { onTranscript: this.onTranscript, onLevel: this.onMicLevel, onClosed: this.onMicClosed, onMicLost: () => this.set({ problem: 'recognitionFailed' }), onMicBack: this.onMicBack, onFailed: () => this.set({ phase: 'blocked', problem: 'recognitionFailed' }) }, () => this.live && !this.state.muted && this.state.phase !== 'blocked', () => this.links.names)
    }

    subscribe = (listener: () => void) => {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }

    getSnapshot = () => this.state

    connect(links: CallLinks): void {
        this.links = links
    }

    // How loud the call is right now, from 0 to 1: the caller's voice while they talk, the coworker's
    // while it answers. Handed straight to an animation, never through the state.
    onLevel(listener: ((level: number) => void) | null): void {
        this.levelListener = listener
    }

    private set(patch: Partial<CallState>): void {
        this.state = { ...this.state, ...patch }
        this.listeners.forEach(listener => listener())
    }

    async start(): Promise<void> {
        if (this.live) return
        this.live = true
        this.startedAt = Date.now()
        if (!(await this.listener.start())) return this.set({ phase: 'blocked', problem: 'microphoneBlocked' })
        if (!this.live) return
        await Promise.all([this.speaker.prepare(this.deps.acks), setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => {})])
        if (!this.live) return
        // Open before the greeting, as it is before every answer, to hear what is said over it.
        this.listener.resume()
        // The coworker picks up before the caller says anything: the ringing covers the cold start of
        // its CLI, and the first real question lands on a warm one.
        this.beginTurn('', CALL_PICK_UP_MARKER, Date.now(), false)
    }

    // What the call ends on, for the product numbers: how long, how many turns, how fast it answered,
    // how often the microphone failed.
    summary(): { seconds: number; turns: number; medianReplyMs: number | null; micFailures: number } {
        return { seconds: Math.round((Date.now() - (this.state.pickedUpAt ?? this.startedAt)) / 1000), turns: this.turnCount, medianReplyMs: medianReplyMs(this.waits), micFailures: this.listener.micFailures }
    }

    dispose(): void {
        if (!this.live) return
        this.live = false
        this.clearTimers()
        this.listener.dispose()
        const turn = this.turn
        if (turn && !turn.settled) {
            this.settle(turn)
            if (!turn.streamDone) this.links.stop()
        }
        turn?.line.close()
        this.turn = null
        this.speaker.dispose()
        setAudioModeAsync({ allowsRecording: false }).catch(() => {})
    }

    // A tap while the coworker works or talks: it stops there and the caller has the floor again.
    interrupt(): void {
        const turn = this.turn
        if (!turn || turn.settled || turn.n === PICK_UP_TURN) return
        this.stopTurn(turn)
        this.listen()
    }

    setMuted(muted: boolean): void {
        this.set({ muted })
        if (muted) {
            this.forgetHeard()
            this.listener.pause()
        } else this.listener.resume()
    }

    // The conversation turned the message down because the run just stopped still holds it.
    refused(): void {
        const turn = this.turn
        if (!turn || turn.settled) return
        this.stopTurn(turn)
        this.set({ problem: 'stillAnswering' })
        this.listen()
    }

    onStream(messages: UIMessage[], busy: boolean, error: Error | undefined): void {
        this.lastMessageId = messages.at(-1)?.id
        const turn = this.turn
        if (!turn || turn.settled || turn.streamDone) return
        if (busy) turn.sawBusy = true
        if (error && turn.sawBusy) {
            this.stopTurn(turn)
            this.set({ problem: 'sendFailed' })
            return this.listen()
        }
        // A conversation picked up again may hold the same words, already answered: never read out again.
        const reply = replyTo(messages.slice(messages.findIndex(message => message.id === turn.after) + 1), turn.sent)
        const text = reply ? replyText(reply) : ''
        if (reply && text.length >= turn.offset) {
            const { sentences, next } = takeSentences(text, turn.offset, turn.firstSentence)
            turn.offset = next
            if (sentences.length) turn.firstSentence = false
            sentences.flatMap(sentence => speakablePieces(sentence)).forEach(piece => turn.line.say(piece))
            const tool = liveToolOf(reply)
            if (tool?.name !== this.state.tool?.name) this.set({ tool })
        }
        if (!turn.sawBusy || busy) return
        turn.streamDone = true
        const rest = spokenText(text.slice(turn.offset))
        turn.offset = text.length
        speakablePieces(rest).forEach(piece => turn.line.say(piece))
        this.listenOnceSaid(turn)
    }

    private beginTurn(heard: string, sent: string, speechEndAt: number, held: boolean): void {
        const turn: Turn = { n: this.turnCount, heard, sent, after: this.lastMessageId, speechEndAt, held, sawBusy: false, streamDone: false, settled: false, offset: 0, firstSentence: true, heardAt: null, line: null as unknown as Line }
        turn.line = this.speaker.line(held, {
            onSaying: sentence => this.heardSaying(turn, sentence),
            onWords: count => {
                if (!turn.settled && count !== this.state.spokenWords) this.set({ spokenWords: count })
            },
            onLevel: level => {
                if (!turn.settled) this.levelListener?.(level)
            },
            onIdle: () => this.onLineIdle(turn),
        })
        this.turn = turn
        this.links.send(sent)
        if (!held) this.release(turn)
    }

    // The caller's turn is over: what the answer already has plays, the rest follows as it comes.
    private release(turn: Turn): void {
        turn.held = false
        if (turn.heardAt === null) this.speaker.waiting(true)
        if (turn.n !== PICK_UP_TURN) this.ackTimer = setTimeout(() => this.acknowledge(turn), ACK_DELAY_MS)
        turn.line.release()
        this.listenOnceSaid(turn)
    }

    private acknowledge(turn: Turn): void {
        this.ackTimer = null
        if (turn.settled || turn.heardAt !== null) return
        const ack = this.speaker.nextAck()
        if (ack && turn.line.acknowledge(ack)) this.speaker.waiting(false)
    }

    private heardSaying(turn: Turn, sentence: string): void {
        if (turn.settled) return
        this.speaker.waiting(false)
        if (turn.heardAt === null) {
            turn.heardAt = Date.now()
            // The call is picked up at the first word the coworker says, whichever turn it comes on.
            this.pickedUp()
            if (turn.n !== PICK_UP_TURN) this.waits.push({ turn: turn.n, replyMs: turn.heardAt - turn.speechEndAt })
        }
        this.set({ phase: 'speaking', saying: sentence, spokenWords: 0 })
    }

    // The line went quiet: an acknowledgement over before the answer came, or everything said.
    private onLineIdle(turn: Turn): void {
        if (turn.settled) return
        if (!turn.streamDone && this.state.phase === 'speaking') {
            this.set({ phase: 'thinking', saying: '', spokenWords: 0 })
            this.speaker.waiting(true)
        }
        this.listenOnceSaid(turn)
    }

    private listenOnceSaid(turn: Turn): void {
        if (!turn.streamDone || !turn.line.idle || turn.held || turn.settled) return
        this.settle(turn)
        if (this.overGreeting) return this.takeFloor(this.overGreeting)
        if (turn.n === PICK_UP_TURN && !this.leftOutLetters) return this.listenOn(turn)
        this.listen()
    }

    private pickedUp(): void {
        if (this.state.pickedUpAt !== null) return
        this.set({ pickedUpAt: Date.now() })
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    }

    private settle(turn: Turn): void {
        turn.settled = true
        this.speaker.waiting(false)
    }

    // The turn stops where it is: its voice goes quiet and its run is stopped.
    private stopTurn(turn: Turn): void {
        this.settle(turn)
        turn.line.close()
        if (!turn.streamDone) this.links.stop()
    }

    private listen(): void {
        if (!this.live) return
        this.forgetHeard()
        this.levelListener?.(0)
        this.set({ phase: 'listening', saying: '', spokenWords: 0, tool: null })
        // The microphone stayed open while the coworker talked: what it heard then is dropped.
        this.listener.restart()
    }

    // Nothing was heard over the greeting so far, but a word said at its very end may still be on its way
    // from the recognizer: the microphone stays open for it.
    private listenOn(greeting: Turn): void {
        this.greeted = { at: Date.now(), said: greeting.line.said }
        this.levelListener?.(0)
        this.set({ phase: 'listening', saying: '', spokenWords: 0, tool: null })
        this.listener.resume()
    }

    private forgetHeard(): void {
        this.clearTimers()
        this.heardLetters = ''
        this.overGreeting = ''
        this.set({ heard: '' })
    }

    private clearTimers(): void {
        for (const timer of [this.silenceTimer, this.earlyTimer, this.ackTimer]) if (timer) clearTimeout(timer)
        this.silenceTimer = null
        this.earlyTimer = null
        this.ackTimer = null
    }

    private answering(): boolean {
        return this.state.phase === 'thinking' || this.state.phase === 'speaking'
    }

    private onTranscript = (transcript: string): void => {
        const letters = lettersOf(transcript)
        if (!letters || this.state.muted) return
        if (this.turn?.n === PICK_UP_TURN && !this.turn.settled) return this.hearOverGreeting(this.turn, transcript, letters)
        if (this.answering()) return this.cutIn(transcript)
        if (this.state.phase !== 'listening') return
        if (Date.now() - this.greeted.at < GREETING_ECHO_MS && this.isGreetingBack(transcript, this.greeted.said)) return this.listen()
        this.set({ heard: transcript, problem: null })
        if (letters !== this.heardLetters) {
            this.heardLetters = letters
            this.lastWordAt = Date.now()
            // The caller went on after the answer was asked for: it is asked again at the end.
            this.dropEarly()
        }
        this.scheduleSilence()
    }

    private onMicLevel = (level: number, raw: number): void => {
        if (this.state.phase !== 'listening' || this.state.muted) return
        this.levelListener?.(level)
        if (raw < VOICE_LEVEL) return
        this.lastVoiceAt = Date.now()
        this.scheduleSilence()
    }

    private onMicBack = (): void => {
        if (this.state.problem === 'recognitionFailed') this.set({ problem: null })
    }

    private onMicClosed = (): void => {
        if (this.state.phase === 'listening' && this.heardLetters) this.endTurn()
    }

    private scheduleSilence(): void {
        if (!this.heardLetters || this.state.phase !== 'listening') return
        const transcript = this.state.heard
        const lastActivity = lastActivityAt(this.lastWordAt, this.lastVoiceAt)
        const now = Date.now()
        if (this.silenceTimer) clearTimeout(this.silenceTimer)
        this.silenceTimer = setTimeout(this.endTurn, Math.max(0, lastActivity + silenceAfter(transcript, this.deps.hanging) - now))
        if (this.earlyTimer) clearTimeout(this.earlyTimer)
        this.earlyTimer = null
        if (sendsEarly(transcript, this.deps.hanging) && !this.heldTurn()) this.earlyTimer = setTimeout(this.sendEarly, Math.max(0, lastActivity + EARLY_SILENCE_MS - now))
    }

    private heldTurn(): Turn | null {
        const turn = this.turn
        return turn && !turn.settled && turn.held ? turn : null
    }

    private sendEarly = (): void => {
        this.earlyTimer = null
        const heard = this.state.heard.trim()
        if (this.state.phase !== 'listening' || !heard || (this.turn && !this.turn.settled)) return
        this.turnCount += 1
        this.beginTurn(heard, heard, this.lastWordAt || Date.now(), true)
    }

    private dropEarly(): void {
        const turn = this.heldTurn()
        if (!turn) return
        this.stopTurn(turn)
        this.turn = null
        // The early send counted a turn the caller had not finished: the one sent again counts instead.
        this.turnCount -= 1
    }

    // The greeting goes to its end: what is said over it is kept for then. What was said while it rang is
    // left out, the greeting being the answer to it.
    private hearOverGreeting(greeting: Turn, transcript: string, letters: string): void {
        if (greeting.heardAt === null || this.isGreetingBack(transcript, greeting.line.said)) {
            this.leftOutLetters = letters
            return
        }
        if (letters === this.leftOutLetters || letters === lettersOf(this.overGreeting) || isHesitation(transcript, this.deps.hanging)) return
        this.overGreeting = transcript
        this.lastWordAt = Date.now()
    }

    private isGreetingBack(transcript: string, said: string): boolean {
        return !isHesitation(transcript, this.deps.hanging) && !speaksOver(transcript, said, this.deps.hanging)
    }

    // Words heard while the coworker works or talks: it stops, and they start the caller's next turn.
    private cutIn(transcript: string): void {
        const turn = this.turn
        if (!turn || turn.settled || !cutsIn(transcript, turn.line.said)) return
        this.stopTurn(turn)
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
        this.lastWordAt = Date.now()
        this.takeFloor(transcript)
    }

    // The caller's turn starts on words already heard: the microphone stays open on them.
    private takeFloor(transcript: string): void {
        this.clearTimers()
        this.overGreeting = ''
        this.heardLetters = lettersOf(transcript)
        this.set({ phase: 'listening', saying: '', spokenWords: 0, tool: null, heard: transcript, problem: null })
        this.scheduleSilence()
    }

    private endTurn = (): void => {
        this.clearTimers()
        const heard = this.state.heard.trim()
        if (this.state.phase !== 'listening' || !heard) return
        if (isHesitation(heard, this.deps.hanging) && !this.heldTurn()) return this.listen()
        this.heardLetters = ''
        this.levelListener?.(0)
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
        const early = this.heldTurn()
        this.set({ phase: 'thinking', saying: '', spokenWords: 0, tool: null })
        // A fresh transcript for what is said over the answer; the recognizer reopens on its own.
        this.listener.restart()
        // iOS refines what it heard after the early send (a full stop, a capital): the same letters are the same turn.
        if (early && lettersOf(early.heard) === lettersOf(heard)) return this.release(early)
        this.dropEarly()
        this.turnCount += 1
        this.beginTurn(heard, heard, this.lastWordAt || Date.now(), false)
    }
}
