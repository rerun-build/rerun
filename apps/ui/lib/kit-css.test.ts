import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO = path.resolve(import.meta.dirname, '../../..')
const KIT_STYLES = 'packages/ui/src/styles.css'

// Strings stay: `@source "…/dist/*.js"` holds a `/*` that opens no comment.
function withoutComments(css: string): string {
    return css.replace(/"[^"\n]*"|\/\*[\s\S]*?\*\//g, match => (match[0] === '"' ? match : ''))
}

function enclosingBlocks(css: string, index: number): string[] {
    const open: string[] = []
    let headerStart = 0
    for (let i = 0; i < index; i++) {
        if (css[i] === '{') open.push(css.slice(headerStart, i).trim())
        if (css[i] === '}') open.pop()
        if (css[i] === '{' || css[i] === '}' || css[i] === ';') headerStart = i + 1
    }
    return open
}

function keyframes(css: string, name: string): string | null {
    const start = css.search(new RegExp(`@keyframes\\s+${name}\\s*\\{`))
    if (start === -1) return null
    let depth = 0
    for (let i = css.indexOf('{', start); i < css.length; i++) {
        if (css[i] === '{') depth++
        if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1)
    }
    return null
}

describe('kit CSS', () => {
    // tw-animate-css animates `filter: blur()` in `enter` and `exit`: a blur keeps the animation off the
    // compositor, so the task that opens a menu eats its entry (RER-1372).
    it.each(['enter', 'exit'])('redefines @keyframes %s without a filter', name => {
        const css = withoutComments(readFileSync(path.join(REPO, KIT_STYLES), 'utf8'))
        const rule = keyframes(css, name)
        expect(rule, `${KIT_STYLES} defines @keyframes ${name}`).not.toBeNull()
        expect(rule).not.toMatch(/filter\s*:/)
        const insideTheme = enclosingBlocks(css, css.indexOf(rule!)).some(header => header.startsWith('@theme'))
        expect(insideTheme, 'inside @theme, or the keyframes of tw-animate-css win').toBe(true)
    })
})
