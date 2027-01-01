import { messageText } from './message-text.js'
import { spokenWordsOf, UNSPACED } from './speech-chunks.js'

// How a voice call takes turns, the same on the phone and in the web app: when the caller is done,
// when what they say cuts the coworker off, which message answers a turn, how long it made them wait.

// When the caller is done talking. A recognizer's own pauses are too short for a person thinking out
// loud, so the call keeps its own clock: a silence long enough after the last new word.
export const TURN_SILENCE_MS = 1300
// A question is over when it is asked: its mark ends the turn sooner than a trailing thought would.
export const QUESTION_SILENCE_MS = 700
// A sentence left hanging on a word that calls for more ("and", "because", "uh") waits longer.
export const HANGING_SILENCE_MS = 2200
// Sent once the caller paused this long after a whole sentence: the answer is on its way while the
// call still waits for the end of the silence, and is dropped if they go on talking.
export const EARLY_SILENCE_MS = 500
// A lone word is as often the start of a sentence as an answer: it waits for the whole silence.
const EARLY_MIN_WORDS = 2
// The microphone level (the phone recognizer's scale, -2 to 10) above which someone is talking. A
// voice heard without new words (a long word, a hesitation) holds the turn open, never by more than this.
export const VOICE_LEVEL = 3
export const VOICE_HOLD_MAX_MS = 1500

// iOS refines a transcript after the person stopped talking (a capital, a comma): only new letters
// count as speech, or the silence would never be long enough.
export function lettersOf(transcript: string): string {
    return transcript.toLowerCase().replace(/[\s.,;:!?…'"«»()¿¡、。，！？-]+/g, '')
}

// The sounds of someone who has not said anything yet, however the recognizer spells them.
const HESITATION = /^(?:h+m+|m+|[aeou]+h+m*|u+m+|[äö]+h*m*|嗯|呃)$/

// Nothing to answer: no word at all, or a lone "hmm" or "euh". Any other lone word is a turn ("Oui.",
// "Hello?", the name of an app). `hanging`: the app language's own hesitations, when the call has them.
export function isHesitation(transcript: string, hanging?: ReadonlySet<string>): boolean {
    const [word, ...rest] = spokenWordsOf(transcript)
    if (!word) return true
    return rest.length === 0 && (HESITATION.test(word) || !!hanging?.has(word))
}

function endsOnQuestion(transcript: string): boolean {
    return /[?!？！]["')\]»]*\s*$/.test(transcript)
}

// How long a silence after `transcript` must last before the turn is over. `hanging`: the words of
// the app's language that call for more.
export function silenceAfter(transcript: string, hanging: ReadonlySet<string>): number {
    const words = spokenWordsOf(transcript)
    if (isHesitation(transcript, hanging)) return HANGING_SILENCE_MS
    if (endsOnQuestion(transcript)) return QUESTION_SILENCE_MS
    if (endsHanging(transcript, words, hanging)) return HANGING_SILENCE_MS
    return TURN_SILENCE_MS
}

// Without spaces, the last word is the end of the letters: "然后" ends "我想发报告然后".
function endsHanging(transcript: string, words: string[], hanging: ReadonlySet<string>): boolean {
    const last = words.at(-1) ?? ''
    if (!UNSPACED.test(last)) return hanging.has(last)
    const letters = lettersOf(transcript)
    return [...hanging].some(word => UNSPACED.test(word) && letters.endsWith(word))
}

// A whole sentence, worth sending before the silence is over.
export function sendsEarly(transcript: string, hanging: ReadonlySet<string>): boolean {
    return spokenWordsOf(transcript).length >= EARLY_MIN_WORDS && silenceAfter(transcript, hanging) < HANGING_SILENCE_MS
}

// When the turn ends: the silence counts from the last new word, or from the voice still heard after
// it, held no longer than VOICE_HOLD_MAX_MS.
export function lastActivityAt(lastWordAt: number, lastVoiceAt: number): number {
    return Math.max(lastWordAt, Math.min(lastVoiceAt, lastWordAt + VOICE_HOLD_MAX_MS))
}

// Words heard while the coworker talks stop it, unless they are mostly its own words coming back
// through the loudspeaker.
const BARGE_MIN_WORDS = 2
const ECHO_SHARE = 0.6

function echoes(words: string[], said: string): boolean {
    const own = new Set(spokenWordsOf(said))
    return words.filter(word => own.has(word)).length / words.length >= ECHO_SHARE
}

// `said`: everything the coworker said out loud in this turn so far.
export function cutsIn(transcript: string, said: string): boolean {
    const words = spokenWordsOf(transcript)
    return words.length >= BARGE_MIN_WORDS && !echoes(words, said)
}

// Words said over the greeting: they do not stop it, they are the caller's first turn once it is over.
// A lone "Hello?" counts, unlike a cut-in, since nothing is lost by letting the greeting end.
export function speaksOver(transcript: string, said: string, hanging?: ReadonlySet<string>): boolean {
    return !isHesitation(transcript, hanging) && !echoes(spokenWordsOf(transcript), said)
}

// The wait a caller feels on one turn: from the end of their sentence to the first sound of the
// answer, the acknowledgement included. Null when nothing was heard (a turn cut short).
export type TurnWait = { turn: number; replyMs: number | null }

export function medianReplyMs(waits: readonly TurnWait[]): number | null {
    const heard = waits.flatMap(wait => (wait.replyMs === null ? [] : [wait.replyMs])).sort((a, b) => a - b)
    if (heard.length === 0) return null
    const middle = Math.floor(heard.length / 2)
    return Math.round(heard.length % 2 ? heard[middle]! : (heard[middle - 1]! + heard[middle]!) / 2)
}

type TurnPart = { type: string; text?: string; state?: string }
type TurnMessage = { role: string; parts: readonly TurnPart[] }

// The answer to the message a turn sent, once the stream holds it.
export function replyTo<M extends TurnMessage>(messages: readonly M[], sent: string): M | undefined {
    const asked = messages.findLastIndex(message => message.role === 'user')
    if (asked < 0 || messageText(messages[asked]!) !== sent) return undefined
    return messages.slice(asked + 1).findLast(message => message.role === 'assistant')
}

// A text part the model has closed ends its sentence even without a terminator: what comes next is
// a tool call, and the announcement before it has to be said now.
export function replyText(message: TurnMessage): string {
    return message.parts.map(part => (part.type === 'text' ? (part.text ?? '') + (part.state === 'done' ? '\n' : '') : '')).join('')
}
