import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { RegExpParser } from '@eslint-community/regexpp'
import ts from 'typescript'

// `eslint-plugin-regexp` reports a repetition that can be entered without consuming anything, not a
// literal opener followed by a class that reads to the end of the text (`<meta[^>]+og:`, `\[\[[^\]]+`):
// on a text that repeats the opener without what closes it, each start reads to the end again. This
// finds them by measure: the opener of each unbounded repetition is repeated over up to 20,000 characters, and
// a pattern whose time grows more than linearly when the text doubles, then doubles again, is reported.

const SKIPPED = /node_modules|\/dist\/|\/scripts\/|\/\.next\/|\.test\.|\/test\/|\/bench\/|\.d\.ts$|\/generated\/|database\.types/
const SIZE = 20_000
const FIRST_SIZE = SIZE / 32
const SLOW_MS = 10
const GROWTH = 2.8
const MAX_PREFIXES = 24
// Non-word characters a greedy run often swallows, each making a word boundary mid-run.
const BOUNDARY_SEPARATORS = ['-', '.', '/', ':']
const SAMPLE_CHARS = ['a', '0', ' ', '-', '_', 'x', '\n', '<', '[', '.', '/', ':', '"', '#', '|', '*', 'A', '=', '(', ',', '\t', '{', '@', '>', ']', ')', "'", '`', '~', '\\', '$', '!', '?', '+', '&', ';', '%']

function* sourceFiles(dir) {
    for (const name of readdirSync(dir)) {
        const file = path.join(dir, name)
        if (SKIPPED.test(file)) continue
        if (statSync(file).isDirectory()) yield* sourceFiles(file)
        else if (/\.(ts|tsx|mts)$/.test(name)) yield file
    }
}

function matcherOf(raw, flags) {
    try {
        return new RegExp(`^(?:${raw})$`, flags.replace(/[gy]/g, ''))
    } catch {
        return null
    }
}

function sampleOf(raw, flags) {
    const matcher = matcherOf(raw, flags)
    return matcher ? (SAMPLE_CHARS.find(char => matcher.test(char)) ?? null) : null
}

// Each text that leads into an unbounded repetition and holds one character of it, kept only when that
// repetition also reads every character of the text: then a later start is read again from an earlier one.
function openers(pattern, flags) {
    const found = new Map()
    const walkAlternative = (elements, index, sofar, stops) => {
        if (found.size >= MAX_PREFIXES) return []
        if (index >= elements.length) return [{ sofar, stops }]
        return walkElement(elements[index], sofar, stops).flatMap(state => walkAlternative(elements, index + 1, state.sofar, state.stops))
    }
    const walkElement = (element, sofar, stops) => {
        switch (element.type) {
            case 'Character':
                return [{ sofar: sofar + String.fromCodePoint(element.value), stops }]
            case 'CharacterClass':
            case 'CharacterSet':
            case 'ExpressionCharacterClass': {
                const char = sampleOf(element.raw, flags)
                return char === null ? [] : [{ sofar: sofar + char, stops }]
            }
            case 'Group':
            case 'CapturingGroup':
                return element.alternatives.slice(0, 4).flatMap(alternative => walkAlternative(alternative.elements, 0, sofar, stops)).slice(0, 6)
            case 'Quantifier': {
                const states = element.min === 0 ? [{ sofar, stops }] : []
                for (const state of walkElement(element.element, sofar, stops)) {
                    if (element.max !== Infinity) states.push(state)
                    else {
                        if (state.sofar && !found.has(state.sofar)) found.set(state.sofar, element.element.raw)
                        if (state.stops < 2) states.push({ sofar: state.sofar, stops: state.stops + 1 })
                    }
                }
                return states.slice(0, 6)
            }
            default:
                return [{ sofar, stops }]
        }
    }
    for (const alternative of pattern.alternatives.slice(0, 6)) walkAlternative(alternative.elements, 0, '', 0)
    return [...found].filter(([opener, repeated]) => {
        const reads = matcherOf(repeated, flags)
        return !reads || [...opener].every(char => reads.test(char))
    }).map(([opener]) => opener)
}

function elapsedMs(run) {
    const started = performance.now()
    run()
    return performance.now() - started
}

const pumped = (token, size) => token.repeat(Math.ceil(size / token.length)).slice(0, size)

// The slowest pumped text of one pattern when its time grows more than linearly, else null.
export function superLinearInput(body, flags) {
    if (flags.includes('y')) return null
    let pattern
    let global
    try {
        pattern = new RegExpParser({ ecmaVersion: 2025 }).parsePattern(body, 0, body.length, { unicode: flags.includes('u'), unicodeSets: flags.includes('v') })
        global = new RegExp(body, [...new Set(`${flags}g`)].join(''))
    } catch {
        return null
    }
    for (const opener of openers(pattern, flags)) {
        // The opener once more with a blank in place of its last character, for a `\b` right after a name;
        // and with a non-word separator the greedy run itself swallows (`a-a-a-`), so a repetition that
        // reads to the end from each word boundary is pumped on the text that makes it do the most work.
        for (const token of [opener, `${opener}\n`, `\n${opener}`, `${opener} `, `${opener.slice(0, -1)} `, ...BOUNDARY_SEPARATORS.map(sep => `${opener}${sep}`)]) {
            for (const tail of ['', '\u0007']) {
                const timeOf = size => elapsedMs(() => (pumped(token, size) + tail).replace(global, ''))
                // Grown from a short text, so a cubic pattern is caught in milliseconds instead of read for hours.
                let size = FIRST_SIZE
                let ms = timeOf(size)
                while (ms <= SLOW_MS && size < SIZE) {
                    size *= 2
                    ms = timeOf(size)
                }
                if (ms <= SLOW_MS) continue
                const doubled = timeOf(size * 2)
                if (doubled / ms > GROWTH && timeOf(size * 4) / doubled > GROWTH) return { token, ms: Math.round(ms), doubledMs: Math.round(doubled) }
            }
        }
    }
    return null
}

// Every regular expression literal of the source files under `dirs`.
function* regexLiterals(root, dirs) {
    for (const dir of dirs) {
        for (const file of sourceFiles(path.join(root, dir))) {
            const source = readFileSync(file, 'utf8')
            const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
            const literals = []
            const visit = node => {
                if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
                    const text = node.getText(tree)
                    const slash = text.lastIndexOf('/')
                    literals.push({ file: path.relative(root, file), line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1, body: text.slice(1, slash), flags: text.slice(slash + 1) })
                }
                ts.forEachChild(node, visit)
            }
            visit(tree)
            yield* literals
        }
    }
}

// The literals whose time grows more than linearly on their own opener, each pattern measured once.
export function superLinearLiterals(root, dirs, isBounded = () => false) {
    const measured = new Map()
    const found = []
    for (const literal of regexLiterals(root, dirs)) {
        if (isBounded(literal)) continue
        const key = `/${literal.body}/${literal.flags}`
        if (!measured.has(key)) measured.set(key, superLinearInput(literal.body, literal.flags))
        const input = measured.get(key)
        if (input) found.push({ ...literal, ...input })
    }
    return found
}
