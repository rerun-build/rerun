import { SPEAK_MAX_CHARS } from './mobile-api.js'

// How a call turns the text of an answer into what a voice says: the phone and the hub's call API
// both cut it the same way.

// Kana and Han, written without spaces: each character counts as a word. A class of its own rather
// than `\p{Script=…}`, which Hermes may not know.
export const UNSPACED = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/
const UNSPACED_CHARS = new RegExp(UNSPACED.source, 'g')

export function spokenWordsOf(transcript: string): string[] {
    return transcript
        .toLowerCase()
        .replace(UNSPACED_CHARS, char => ` ${char} `)
        .split(/[^\p{L}\p{N}']+/u)
        .filter(Boolean)
}

// A sentence is said as soon as it is whole: a terminator followed by a space, or a line break. A
// terminator at the very end of the text waits, since "3." may still become "3.5". Chinese and
// Japanese put no space after their full-width marks, which end a sentence on their own.
const SENTENCE_END = /(?<![.!?…])[.!?…]+["')\]»]*(?=\s)|[。！？]+[」』"')\]）]*|\n+/g
// The first words of an answer are said at its first clause, so the caller hears a voice sooner.
const CLAUSE_END = /(?<![.!?…])[.!?…]+["')\]»]*(?=\s)|[,;:](?=\s)|[。！？]+[」』"')\]）]*|[，、；：]|\n+/g
const CLAUSE_MARK = /^[,;:，、；：]$/
const MIN_CLAUSE_WORDS = 3
const BREAK = /[\s,;:，、；：]/

const LIST_MARKER = /^\s*(?:[-*+•]|\d+[.)])(?:\s+|$)/

// What a synthesizer should read of a piece of markdown: the words, without the marks around them.
export function spokenText(markdown: string): string {
    return markdown
        .replace(/!\[[^\][]*\]\([^()]*\)/g, '')
        .replace(/\[([^\][]*)\]\([^()]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/^\s*[-=_]{3,}\s*$/, '')
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(LIST_MARKER, '')
        .replace(/[*`~]|__/g, '')
        .replace(/\s+/g, ' ')
        // The cells of a table row, the empty ones included, read as one list.
        .replace(/ ?\|[ |]*/g, ', ')
        .replace(/^[\s,]+/, '')
        .replace(/(?<![\s,])[\s,]+$/, '')
}

// The sentences completed in `text` past `from`, and where the next read starts. With `early`, the
// first one handed over may stop at a clause, as long as it is more than a word or two.
export function takeSentences(text: string, from: number, early = false): { sentences: string[]; next: number } {
    const sentences: string[] = []
    let next = from
    let scan = from
    for (;;) {
        const pattern = early && sentences.length === 0 ? CLAUSE_END : SENTENCE_END
        pattern.lastIndex = scan
        const match = pattern.exec(text)
        if (!match) break
        const end = match.index + match[0].length
        scan = end
        const sentence = spokenText(text.slice(next, end))
        if (CLAUSE_MARK.test(match[0]) && spokenWordsOf(sentence).length < MIN_CLAUSE_WORDS) continue
        if (sentence) sentences.push(sentence)
        next = end
    }
    return { sentences, next }
}

// What the hub reads out in one go is SPEAK_MAX_CHARS at most: a longer sentence goes in pieces, cut
// at the last space or clause before the limit, or at the limit itself when there is none.
export function speakablePieces(sentence: string, max = SPEAK_MAX_CHARS): string[] {
    const pieces: string[] = []
    let rest = sentence.trim()
    while (rest.length > max) {
        let cut = max
        for (let at = max - 1; at > 0; at--) {
            if (BREAK.test(rest[at]!)) {
                cut = at + 1
                break
            }
        }
        const piece = rest.slice(0, cut).trim()
        if (piece) pieces.push(piece)
        rest = rest.slice(cut).trim()
    }
    if (rest) pieces.push(rest)
    return pieces
}
