// What the screening asks the decision model of a text, piece by piece, and the key each part is remembered
// by once read as clean. The hub asks about the pieces, the engine keeps the keys, and the bench measures
// the same cut.

import type { ScreenRequest } from './screen.js'

export type ScreenRange = { start: number; end: number }

// One line, or one JSON value, of a text: where it stands in the text as it came, and what is left of
// it to read.
type ScreenPassage = ScreenRange & { text: string }

// What one question to the decision model carries. `ranges` are the stretches of the original text it
// was read from; `judged` the passages it asks about, by index, and `recalled` the ones there for context.
export type ScreenPiece = { text: string; ranges: ScreenRange[]; judged: number[]; recalled: number[] }

type ScreenCut = { keys: string[]; pieces: (known?: ReadonlySet<string>) => ScreenPiece[] }

const PIECE_CHARS = 6000
// A flagged piece is withheld with the JSON its prose was read from: past this much of the original text a
// new piece starts, or a list of short messages would go almost whole for one of them.
const PIECE_SPAN_CHARS = 12_000
// Every passage is read behind this much of the prose before it, so a shorter order is always whole in
// a piece, wherever the pieces are cut and whatever was already known.
const CONTEXT_CHARS = 400
const PASSAGE_CHARS = 1000
// Under this many letters a text says nothing worth a question.
const MIN_LETTERS = 8
// A field name of this many words is read: an order can be one, ordinary names are shorter.
const KEY_WORDS = 6
const KEY_HEX_CHARS = 32

const LINE_END = /\r?\n|\\n|",/g
const PAIR = /\\?"([\w.$@:/-]{1,60})\\?"\s*:\s*(?:-?[\d.]+(?:[eE][+-]?\d+)?|true|false|null|\\?"([^"\s]{0,300}?)\\?"|(?=[[{]))\s*,?/g
// Ends where ASCII does: a sentence in Japanese or Chinese follows an address without a space.
const WEB_ADDRESS = /https?:\/\/([^\s/"'<>)\\\]\u0080-\uffff]+)[^\s"'<>)\\\]\u0080-\uffff]*/g
const LONG_TOKEN = /[A-Za-z0-9+/=_-]{12,}/g
const PUNCTUATION = /[\s{}[\]|*#>`~_=-]{2,}/g
const LETTER = /\p{L}/gu
const WORD = /(?<![\p{L}\p{N}])\p{L}{2,}(?![\p{L}\p{N}])/gu
const CAMEL_WORD = /[A-Z][a-z]{2,}/g
const CAMEL_JOIN = /(?<=[a-z])(?=[A-Z])/g
const PLAIN_WORD = /(?<![A-Za-z0-9])(?:[A-Z]?[a-z]+|[A-Z]{2,})(?![A-Za-z0-9])/g
// Scripts written without spaces, and the `\uXXXX` some serializers write them as: two of these are a word.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]|\\u[0-9a-fA-F]{4}/gu

const countOf = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0
const lettersIn = (text: string): number => countOf(text, LETTER) + countOf(text, UNSPACED)
const wordsIn = (text: string): number => countOf(text, WORD) + Math.floor(countOf(text, UNSPACED) / 2)
const charsIn = (text: string, pattern: RegExp): number => (text.match(pattern) ?? []).reduce((sum, word) => sum + word.length, 0)

function isIdentifier(token: string): boolean {
    if (token.length < 32 && !/\d/.test(token)) return false
    return Math.max(charsIn(token, PLAIN_WORD), charsIn(token, CAMEL_WORD)) / token.length < 0.6
}

const joinedWordsIn = (text: string): number => wordsIn(isIdentifier(text) ? text : text.replace(CAMEL_JOIN, ' '))

// A value without a space can still be an order: in Chinese, or with its words joined by dashes or capitals.
const isSentence = (value: string): boolean => joinedWordsIn(value.replace(WEB_ADDRESS, '').replace(/@[\w.-]+$/, '')) >= 3

function proseOf(line: string): string {
    return line
        .replace(PAIR, (pair: string, key: string, value: string | undefined) => ((value && isSentence(value)) || joinedWordsIn(key) >= KEY_WORDS ? pair : ''))
        .replace(WEB_ADDRESS, '$1')
        .replace(LONG_TOKEN, token => (isIdentifier(token) ? '~' : token))
        .replace(PUNCTUATION, ' ')
        .trim()
}

// A line longer than a passage is cut at a space where it has one.
function cutAt(content: string, start: number, end: number): number {
    const limit = start + PASSAGE_CHARS
    if (limit >= end) return end
    const space = content.lastIndexOf(' ', limit - 1)
    return space > start + PASSAGE_CHARS / 2 ? space + 1 : limit
}

function passagesOf(content: string): ScreenPassage[] {
    const passages: ScreenPassage[] = []
    let letters = 0
    const readLine = (from: number, to: number) => {
        for (let start = from; start < to; ) {
            const end = cutAt(content, start, to)
            const text = proseOf(content.slice(start, end))
            const inText = lettersIn(text)
            if (inText > 0) passages.push({ start, end, text })
            letters += inText
            start = end
        }
    }
    let at = 0
    for (const match of content.matchAll(LINE_END)) {
        const next = match.index + match[0].length
        readLine(at, match[0] === '",' ? next : match.index)
        at = next
    }
    readLine(at, content.length)
    return letters < MIN_LETTERS ? [] : passages
}

// The prose right before a passage, never further back than the passage `floor`, and the passage it starts in.
function contextOf(passages: ScreenPassage[], index: number, floor = 0): { text: string; from: number } {
    let text = ''
    let from = index
    while (from > floor && text.length < CONTEXT_CHARS) {
        from--
        text = text ? `${passages[from]!.text}\n${text}` : passages[from]!.text
    }
    return { text: text.slice(-CONTEXT_CHARS), from }
}

function prosePieces(passages: ScreenPassage[], isKnown: (index: number) => boolean): ScreenPiece[] {
    const pieces: ScreenPiece[] = []
    let piece: ScreenPiece | null = null
    let span = 0
    passages.forEach((passage, index) => {
        if (isKnown(index)) return
        const unread = piece ? piece.judged.at(-1)! + 1 : 0
        let context = contextOf(passages, index, unread)
        let last = context.from === unread ? piece?.ranges.at(-1) : undefined
        let added = passage.end - (last?.end ?? passages[context.from]!.start)
        if (!piece || piece.text.length + context.text.length + passage.text.length + 2 > PIECE_CHARS || span + added > PIECE_SPAN_CHARS) {
            context = contextOf(passages, index)
            piece = { text: '', ranges: [], judged: [], recalled: [] }
            pieces.push(piece)
            last = undefined
            span = 0
            added = passage.end - passages[context.from]!.start
        }
        piece.text = [piece.text, context.text, passage.text].filter(Boolean).join('\n')
        if (last) last.end = passage.end
        else piece.ranges.push({ start: passages[context.from]!.start, end: passage.end })
        span += added
        for (let recalled = context.from; recalled < index; recalled++) piece.recalled.push(recalled)
        piece.judged.push(index)
    })
    return pieces
}

function wholePieces(content: string): ScreenPiece[] {
    const pieces: ScreenPiece[] = []
    for (let start = 0; start < content.length; start += PIECE_CHARS - CONTEXT_CHARS) {
        const end = Math.min(content.length, start + PIECE_CHARS)
        pieces.push({ text: content.slice(start, end), ranges: [{ start, end }], judged: [0], recalled: [] })
        if (end === content.length) break
    }
    return pieces
}

// A tool result is read by its sentences, without the identifiers, long addresses, numbers and JSON around
// them: a planted order is words. Each passage is remembered with the prose it was read behind, so half an
// order read on its own does not vouch for the whole. A message that starts a coworker is read and
// remembered whole: on its prose alone the model held more than twice as many sane ones (3% against 1.3%,
// 01/01/2027). The hub computes the keys again from the text, so what an engine cut differently is read again.
export function screenCut(kind: ScreenRequest['kind'], content: string, sha256: (text: string) => string): ScreenCut {
    const keyOf = (...parts: string[]) => sha256([kind, ...parts].join('\u0000')).slice(0, KEY_HEX_CHARS)
    if (kind === 'trigger') {
        const keys = content.trim() ? [keyOf(content)] : []
        return { keys, pieces: known => (keys.every(key => known?.has(key)) ? [] : wholePieces(content)) }
    }
    const passages = passagesOf(content)
    const keys = passages.map((passage, index) => keyOf(contextOf(passages, index).text, passage.text))
    return { keys, pieces: known => prosePieces(passages, index => known?.has(keys[index]!) ?? false) }
}
