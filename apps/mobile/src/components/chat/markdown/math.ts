import { readInlineMath } from '@rerun/contracts'
import { Marked, type TokenizerExtension, type Tokens } from 'marked'

export type MathToken = Tokens.Generic & { type: 'blockMath' | 'inlineMath'; text: string }

const BLOCK_MATH = /^ {0,3}\$\$((?:(?!\$\$)[\s\S])+?)\$\$[ \t]*(?:\n+|$)/
const INLINE_DISPLAY_MATH = /^\$\$(?=\S)([^$\n]*?\S)\$\$/

// A paragraph that is a `$$…$$` formula and nothing else, the web's display math.
const blockMath: TokenizerExtension = {
    name: 'blockMath',
    level: 'block',
    tokenizer(src) {
        const match = BLOCK_MATH.exec(src)
        return match ? { type: 'blockMath', raw: match[0], text: match[1].trim() } : undefined
    },
}

// `$…$` read by the same rule as the web (`readInlineMath`), so a price stays text; `$$…$$` within a
// sentence too.
const inlineMath: TokenizerExtension = {
    name: 'inlineMath',
    level: 'inline',
    start(src) {
        const index = src.indexOf('$')
        return index === -1 ? undefined : index
    },
    tokenizer(src) {
        const display = INLINE_DISPLAY_MATH.exec(src)
        if (display) return { type: 'inlineMath', raw: display[0], text: display[1] }
        const formula = readInlineMath(src)
        return formula ? { type: 'inlineMath', raw: formula.raw, text: formula.tex } : undefined
    },
}

export const markdownWithMath = new Marked({ gfm: true, extensions: [blockMath, inlineMath] })

const SYMBOLS: Record<string, string> = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
    iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ',
    phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '∘', bullet: '•',
    le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅',
    propto: '∝', ll: '≪', gg: '≫',
    infty: '∞', partial: '∂', nabla: '∇', forall: '∀', exists: '∃', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨',
    in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩',
    emptyset: '∅', varnothing: '∅', setminus: '∖',
    sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮',
    to: '→', rightarrow: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒', implies: '⇒', Leftarrow: '⇐',
    Leftrightarrow: '⇔', iff: '⇔', mapsto: '↦', uparrow: '↑', downarrow: '↓',
    ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
    prime: '′', degree: '°', angle: '∠', perp: '⊥', parallel: '∥', mid: '∣', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
    langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', vert: '|', Vert: '‖',
    quad: ' ', qquad: '  ',
}

const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'dim', 'gcd', 'deg', 'arg', 'mod'])
const TEXT_COMMANDS = new Set(['text', 'textrm', 'textit', 'textbf', 'mathrm', 'mathit', 'mathbf', 'mathsf', 'mathtt', 'operatorname', 'boldsymbol', 'mathcal'])
const SPACES: Record<string, string> = { ',': ' ', ':': ' ', ';': ' ', '!': '', ' ': ' ', '{': '{', '}': '}', $: '$', '%': '%', '&': '&', '#': '#', _: '_', '\\': ' ' }
const BLACKBOARD: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', H: 'ℍ' }
const IGNORED = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'displaystyle', 'limits', 'nolimits'])

const SUPERSCRIPTS: Record<string, string> = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
    a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
    T: 'ᵀ', '′': '′', '*': '*',
}
const SUBSCRIPTS: Record<string, string> = {
    '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
    a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
}

// The group `{…}` that opens at `start`, its braces balanced, and where it ends.
function readGroup(tex: string, start: number): [string, number] {
    let depth = 0
    for (let i = start; i < tex.length; i += 1) {
        if (tex[i] === '\\') i += 1
        else if (tex[i] === '{') depth += 1
        else if (tex[i] === '}' && --depth === 0) return [tex.slice(start + 1, i), i + 1]
    }
    return [tex.slice(start + 1), tex.length]
}

// The argument of a command or a script at `start`: a group, a command, or one character.
function readArgument(tex: string, start: number): [string, number] {
    let i = start
    while (tex[i] === ' ') i += 1
    if (tex[i] === '{') return readGroup(tex, i)
    if (tex[i] === '\\') {
        const command = /^\\([a-zA-Z]+|.)/.exec(tex.slice(i))
        if (command) return [command[0], i + command[0].length]
    }
    return [tex[i] ?? '', i + 1]
}

function script(text: string, map: Record<string, string>, mark: '^' | '_'): string {
    const chars = [...text]
    if (chars.length > 0 && chars.every(char => map[char])) return chars.map(char => map[char]).join('')
    return chars.length === 1 ? `${mark}${text}` : `${mark}(${text})`
}

// A numerator, a denominator or a radicand of several terms keeps its grouping once flattened.
const wrapped = (text: string) => (/[\s+\-−=±∓×·÷⁄,]/.test(text) ? `(${text})` : text)

/**
 * A formula read on a phone that runs no KaTeX: the common LaTeX of an answer turned into the Unicode
 * it stands for (α, x², x₁, ×, ≤, √x, ∞, ∑, a⁄b). What it does not know stays as its source.
 */
export function texToUnicode(tex: string): string {
    let out = ''
    let i = 0
    while (i < tex.length) {
        const char = tex[i]
        if (char === '\\') {
            const command = /^\\([a-zA-Z]+|.)/.exec(tex.slice(i))
            if (!command) {
                out += char
                i += 1
                continue
            }
            const name = command[1]
            i += command[0].length
            if (name in SPACES) out += SPACES[name]
            else if (name in SYMBOLS) out += SYMBOLS[name]
            else if (FUNCTIONS.has(name)) out += name
            else if (IGNORED.has(name)) {
                if (tex[i] === '.') i += 1
            } else if (TEXT_COMMANDS.has(name)) {
                const [argument, next] = readArgument(tex, i)
                out += name.startsWith('text') ? argument : texToUnicode(argument)
                i = next
            } else if (name === 'mathbb') {
                const [argument, next] = readArgument(tex, i)
                out += [...argument].map(letter => BLACKBOARD[letter] ?? letter).join('')
                i = next
            } else if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
                const [numerator, afterNumerator] = readArgument(tex, i)
                const [denominator, next] = readArgument(tex, afterNumerator)
                out += `${wrapped(texToUnicode(numerator))}⁄${wrapped(texToUnicode(denominator))}`
                i = next
            } else if (name === 'sqrt') {
                let degree = ''
                if (tex[i] === '[') {
                    const close = tex.indexOf(']', i)
                    degree = close === -1 ? '' : texToUnicode(tex.slice(i + 1, close))
                    i = close === -1 ? i : close + 1
                }
                const [radicand, next] = readArgument(tex, i)
                out += `${degree ? script(degree, SUPERSCRIPTS, '^') : ''}√${wrapped(texToUnicode(radicand))}`
                i = next
            } else if (tex[i] === '{') {
                const [group, next] = readGroup(tex, i)
                out += `${command[0]}{${group}}`
                i = next
            } else out += command[0]
        } else if (char === '^' || char === '_') {
            const [argument, next] = readArgument(tex, i + 1)
            out += script(texToUnicode(argument), char === '^' ? SUPERSCRIPTS : SUBSCRIPTS, char)
            i = next
        } else if (char === '{') {
            const [group, next] = readGroup(tex, i)
            out += texToUnicode(group)
            i = next
        } else if (char === '}') i += 1
        else if (char === '~') {
            out += ' '
            i += 1
        } else if (char === "'") {
            out += '′'
            i += 1
        } else {
            out += char
            i += 1
        }
    }
    return out
}
