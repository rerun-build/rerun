import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO = path.resolve(import.meta.dirname, '../../..')
const KIT_STYLES = 'packages/ui/src/styles.css'
const CSS_ROOTS = ['apps/ui/app', 'packages/ui/src']
const SOURCE_ROOTS = ['apps/ui/app', 'apps/ui/components', 'apps/ui/ee', 'apps/ui/lib', 'apps/ui/hooks', 'packages/ui/src']

function filesUnder(root: string, extension: RegExp): string[] {
    return readdirSync(path.join(REPO, root), { recursive: true, encoding: 'utf8' })
        .filter(file => extension.test(file) && !file.includes('node_modules') && !/\.test\.tsx?$/.test(file))
        .map(file => path.join(root, file))
}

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

// A `:has()` nested in `:is()` or `:where()` makes Chrome restyle the whole page from <html> on every
// insertion anywhere (RER-1372): a menu opening paid three full restyles.
function hasInsideIs(selector: string): boolean {
    const open: string[] = []
    for (let i = 0; i < selector.length; i++) {
        if (selector[i] === '(') {
            const name = selector.slice(0, i).match(/:([a-z-]+)$/)?.[1] ?? ''
            if (name === 'has' && open.some(fn => fn === 'is' || fn === 'where')) return true
            open.push(name)
        }
        if (selector[i] === ')') open.pop()
    }
    return false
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

    it('no stylesheet nests :has() in :is() or :where()', () => {
        const offenders = CSS_ROOTS.flatMap(root => filesUnder(root, /\.css$/)).flatMap(file =>
            [...withoutComments(readFileSync(path.join(REPO, file), 'utf8')).matchAll(/([^{};]+)\{/g)]
                .map(match => match[1].trim())
                .filter(hasInsideIs)
                .map(selector => `${file}  ${selector.slice(0, 120)}`)
        )
        expect(offenders, 'put :has() on the element it styles, or use :focus-within').toEqual([])
    })

    it('no component uses group-has-* or peer-has-* (Tailwind compiles them to :has() inside :is())', () => {
        const offenders = SOURCE_ROOTS.flatMap(root => filesUnder(root, /\.tsx?$/)).flatMap(file =>
            readFileSync(path.join(REPO, file), 'utf8')
                .split('\n')
                .flatMap((line, index) => (/\b(?:group|peer)-has-/.test(line) ? [`${file}:${index + 1}`] : []))
        )
        expect(offenders, 'put has-[…] on the parent and target the child: has-[x]:[&>[data-y]]:hidden').toEqual([])
    })
})
