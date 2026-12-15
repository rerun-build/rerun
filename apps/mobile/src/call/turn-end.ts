// When the caller is done talking. The recognizer's own pauses are too short for a person thinking
// out loud, so the call keeps its own clock: a silence long enough after the last new word.
export const TURN_SILENCE_MS = 1300
// A question is over when it is asked: its mark ends the turn sooner than a trailing thought would.
export const QUESTION_SILENCE_MS = 700
// A sentence left hanging on a word that calls for more ("and", "because", "uh") waits longer.
export const HANGING_SILENCE_MS = 2200
// Fewer words than this is a cough or a breath the recognizer read as speech: it never ends a turn.
export const MIN_TURN_WORDS = 2
// Sent once the caller paused this long after a whole sentence: the answer is on its way while the
// call still waits for the end of the silence, and is dropped if they go on talking.
export const EARLY_SILENCE_MS = 500
// The microphone level (the recognizer's scale, -2 to 10) above which someone is talking. A voice
// heard without new words (a long word, a hesitation) holds the turn open, never by more than this.
export const VOICE_LEVEL = 3
export const VOICE_HOLD_MAX_MS = 1500

// Kana and Han, written without spaces: each character counts as a word. A class of its own rather
// than `\p{Script=…}`, which Hermes may not know.
const UNSPACED = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/
const UNSPACED_CHARS = new RegExp(UNSPACED.source, 'g')

export function wordsOf(transcript: string): string[] {
    return transcript
        .toLowerCase()
        .replace(UNSPACED_CHARS, char => ` ${char} `)
        .split(/[^\p{L}\p{N}']+/u)
        .filter(Boolean)
}

// iOS refines a transcript after the person stopped talking (a capital, a comma): only new letters
// count as speech, or the silence would never be long enough.
export function lettersOf(transcript: string): string {
    return transcript.toLowerCase().replace(/[\s.,;:!?…'"«»()¿¡、。，！？-]+/g, '')
}

function endsOnQuestion(transcript: string): boolean {
    return /[?!？！]["')\]»]*\s*$/.test(transcript)
}

// How long a silence after `transcript` must last before the turn is over. `hanging`: the words of
// the app's language that call for more.
export function silenceAfter(transcript: string, hanging: ReadonlySet<string>): number {
    const words = wordsOf(transcript)
    if (words.length < MIN_TURN_WORDS) return HANGING_SILENCE_MS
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
    return silenceAfter(transcript, hanging) < HANGING_SILENCE_MS
}

// When the turn ends: the silence counts from the last new word, or from the voice still heard after
// it, held no longer than VOICE_HOLD_MAX_MS.
export function lastActivityAt(lastWordAt: number, lastVoiceAt: number): number {
    return Math.max(lastWordAt, Math.min(lastVoiceAt, lastWordAt + VOICE_HOLD_MAX_MS))
}
