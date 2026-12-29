// How long a text takes to turn into another: a step reveals one more character, and a character
// shows random letters for `spins` steps, or one or two more, before it settles.
export const SCRAMBLE = { stepMs: 1000 / 48, spins: 3 } as const

// A settled character, or how many random letters are left before one settles; null draws nothing yet.
type Cell = string | number | null

const LATIN = Array.from('abcdefghijklmnopqrstuvwxyz')
const IS_LATIN = /\p{Script=Latin}/u
const IS_LETTER = /\p{L}/u

const randomInt = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1))

// Firefox has no Segmenter before version 125: an emoji may then split while it spins.
const graphemes = (text: string) => ('Segmenter' in Intl ? Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment) : Array.from(text))

/**
 * Turns `from` into `to`, one step per call: random letters take over, then `to` settles from its first
 * character to its last. Spaces are never scrambled. A Latin title spins through a to z; another script
 * spins through the letters of the two texts, which its font is sure to draw.
 */
export function createScramble(from: string, to: string): () => { text: string; done: boolean } {
    const target = graphemes(to)
    const cells: Cell[] = graphemes(from)
    const ownLetters = [...new Set([...target, ...graphemes(from)])].filter(char => IS_LETTER.test(char) && !IS_LATIN.test(char))
    let revealed = 0

    const spinUnlessSpace = (char: string | undefined, spins: number | null): Cell => (char === ' ' ? char : spins)

    const randomLetter = (at: number) => {
        const isLatin = target[at] !== undefined && IS_LATIN.test(target[at])
        const letters = isLatin || ownLetters.length === 0 ? LATIN : ownLetters
        return letters[randomInt(0, letters.length - 1)]
    }

    const reveal = () => {
        if (revealed === target.length) return
        cells[revealed] = spinUnlessSpace(target[revealed], SCRAMBLE.spins + randomInt(0, 2))
        revealed++
    }

    // A longer text loses its end two characters at a time, a shorter one grows by one.
    const resize = () => {
        if (cells.length > target.length) {
            cells.pop()
            cells.splice(target.length, 1)
        } else if (cells.length < target.length) cells.push(spinUnlessSpace(target[cells.length], null))
    }

    const spinOneAhead = () => {
        if (revealed === target.length) return
        const at = randomInt(revealed, cells.length)
        const cell = cells[at]
        if (cell !== undefined && typeof cell !== 'number') cells[at] = spinUnlessSpace(cell ?? undefined, SCRAMBLE.spins)
    }

    const draw = () =>
        cells
            .map((cell, at) => {
                if (typeof cell === 'string') return cell
                if (cell === null) return ''
                if (cell > 0) {
                    if (at <= revealed) cells[at] = cell - 1
                    return randomLetter(at)
                }
                cells[at] = target[at] ?? null
                return target[at] ?? ''
            })
            .join('')

    return () => {
        reveal()
        resize()
        spinOneAhead()
        const text = draw()
        return { text, done: text === to }
    }
}
