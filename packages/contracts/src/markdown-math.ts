// A `$…$` formula read the way Pandoc reads one, so a price is never taken for math: no space just
// inside either dollar, no digit right after the closing one, and `\$` stays a dollar.
const FORMULA = String.raw`\$(?=[^\s$])((?:\\.|[^$\\\n])*?(?:\\.|[^\s\\$]))\$(?![$\d])`

const FORMULA_AT_START = new RegExp(`^${FORMULA}`)
const FORMULA_ANYWHERE = new RegExp(String.raw`(?:^|[^\\$])${FORMULA}`, 'm')

export type InlineMath = { raw: string; tex: string }

// The formula `markdown` opens on, if its first `$` opens one.
export function readInlineMath(markdown: string): InlineMath | null {
    const match = FORMULA_AT_START.exec(markdown)
    return match ? { raw: match[0], tex: match[1] } : null
}

export function hasInlineMath(markdown: string): boolean {
    return FORMULA_ANYWHERE.test(markdown)
}
