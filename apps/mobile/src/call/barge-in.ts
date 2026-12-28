import { spokenWordsOf } from '@rerun/contracts'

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
