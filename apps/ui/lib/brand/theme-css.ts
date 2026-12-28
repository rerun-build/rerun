import { THEME_CSS_MAX_LENGTH, isThemeValue, type OrganizationTheme, type ThemeFont, type ThemeFontFace, type ThemeSide } from '@rerun/contracts'

const HAN_FALLBACK = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC"'
// The app's own stack after the agency's font: Arabic, Hebrew and Chinese keep the faces that have their letters.
const TEXT_FALLBACK = `var(--font-noto-arabic,"Noto Sans Arabic"),var(--font-noto-hebrew,"Noto Sans Hebrew"),var(--font-han,${HAN_FALLBACK}),sans-serif`
const CODE_FALLBACK = 'ui-monospace,monospace'

// Part of the address of a served sheet: raise it whenever what `themeCss` writes changes, so browsers
// and CDNs that keep a sheet for a year fetch the new one.
export const THEME_CSS_FORMAT = 1

// Tailwind writes `font-sans` and `font-mono` with the variables next/font sets on <html>, so a font of
// the agency takes their place; `font-heading` is redrawn as a rule of its own.
const familyCss = (font: ThemeFont) => `"${font.family}"`

function fontDeclarations(fonts: OrganizationTheme['fonts']): string {
    const declarations: string[] = []
    if (fonts.text) declarations.push(`--font-inter:${familyCss(fonts.text)}`)
    if (fonts.code) declarations.push(`--font-geist-mono:${familyCss(fonts.code)},${CODE_FALLBACK}`)
    if (fonts.heading) declarations.push(`--font-heading:${familyCss(fonts.heading)},${TEXT_FALLBACK}`)
    return declarations.join(';')
}

// A variable Google font answers one file for every weight: each weight stays a face of its own.
function fontFaces(fonts: OrganizationTheme['fonts'], allowedUrl: (url: string) => boolean): string {
    const seen = new Set<string>()
    const keyOf = ({ family, url, weight, style, unicodeRange }: ThemeFontFace & { family: string }) => [family, url, weight, style, unicodeRange ?? ''].join('|')
    return Object.values(fonts)
        .flatMap(font => (font?.faces ?? []).map(face => ({ family: font!.family, ...face })))
        .filter(face => allowedUrl(face.url) && !seen.has(keyOf(face)) && seen.add(keyOf(face)))
        .map(({ family, url, weight, style, unicodeRange }) => `@font-face{font-family:"${family}";src:url("${url}") format("woff2");font-weight:${weight};font-style:${style};font-display:swap${unicodeRange ? `;unicode-range:${unicodeRange}` : ''}}`)
        .join('')
}

// The variables `brandCss` derives from the single color, which the theme sets through their source:
// `--color-brand` is Tailwind's copy, frozen on the root (see css.ts).
const COPIES: Record<string, string[]> = { brand: ['color-brand', 'brand-glow'], 'brand-text': ['brand-mark'], 'bubble-ink': ['bubble-token'] }

function declarations(side: ThemeSide): string {
    const entries = Object.entries(side).filter((entry): entry is [string, string] => !!entry[1] && isThemeValue(entry[0], entry[1]))
    const copies = entries.flatMap(([name, value]) => (COPIES[name] ?? []).map(copy => [copy, value] as const))
    return [...entries, ...copies].map(([name, value]) => `--${name}:${value.trim()}`).join(';')
}

type ThemeCssOptions = {
    // The addresses a `url()` may reach: the fonts and images Rerun keeps. Anything else is dropped.
    allowedUrl?: (url: string) => boolean
}

const onlyData = (url: string) => isDataUrl(url)

// An organization's theme laid over the defaults and over `brandCss`, its own CSS last. Every value is
// checked again here: the sheet is served to every client of the organization. The light side leaves a
// dark root alone: a value set in light only must not reach the dark theme, which keeps its default.
export function themeCss({ light, dark, fonts, css }: OrganizationTheme, { allowedUrl = onlyData }: ThemeCssOptions = {}): string {
    const families = fontDeclarations(fonts)
    const heading = fonts.heading ? `.font-heading{font-family:var(--font-heading)}` : ''
    return [
        fontFaces(fonts, allowedUrl),
        families && `html:root{${families}}`,
        `html:root:not(.dark),html .light{${declarations(light)}}`,
        `html:root.dark,html .dark{${declarations(dark)}}`,
        heading,
        sanitizeThemeCss(css, allowedUrl),
    ].join('')
}

function isDataUrl(url: string): boolean {
    return /^data:(image\/(png|jpeg|gif|webp|avif|svg\+xml)|font\/woff2)[;,]/i.test(url)
}

// A CSS escape (`\72` or `\r` for `r`) never hides a word from the checks below: the letters, digits and
// dashes it spells are written out. The other escapes stay, so `.md\:flex` still names its class, and an
// escaped `@` or `(` never opens an at-rule nor a function.
function unescapeLetters(css: string): string {
    return css.replace(/\\([0-9a-fA-F]{1,6})\s?|\\([^0-9a-fA-F\r\n\f])/g, (escape, hex: string | undefined, plain: string | undefined) => {
        const code = hex ? Number.parseInt(hex, 16) : plain!.codePointAt(0)!
        if (code > 0x10ffff) return escape
        const char = String.fromCodePoint(code)
        return /[\w-]/.test(char) ? char : escape
    })
}

// The CSS an agency writes for its clients, at its own risk, but which never reaches another address
// nor pulls another sheet in: no `@import`, no `url()` but Rerun's own files and inline images, no
// `image-set()` (it takes bare strings), and no `<` (nothing to close a <style> with).
export function sanitizeThemeCss(css: string, allowedUrl: (url: string) => boolean = onlyData): string {
    // `<` and NUL go before the escapes are read, and what goes after leaves a space: nothing dropped joins
    // its two sides into a new escape, so the checks below read the text as it will be served.
    const plain = unescapeLetters(css.slice(0, THEME_CSS_MAX_LENGTH).replace(/[<\u0000]/g, ''))
        .replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ')
        .replace(/@import[^;]*(;|$)/gi, ' ')
        .replace(/(?:-webkit-)?image-set\s*\(/gi, 'invalid(')
    // The addresses kept are set aside while every other `url(` is broken, then put back.
    const kept: string[] = []
    const closed = plain.lastIndexOf(')') + 1
    const cleaned = (
        plain.slice(0, closed).replace(/url\s*\(([^)]*)\)/gi, (match, body: string) => {
            const url = urlOf(body)
            if (url === null) return match
            return isDataUrl(url) || allowedUrl(url) ? `\u0000${kept.push(match) - 1}\u0000` : 'none'
        }) + plain.slice(closed)
    )
        .replace(/url\s*\(/gi, 'invalid(')
        .replace(/\u0000(\d+)\u0000/g, (_match, index: string) => kept[Number(index)])
    return cleaned.trim()
}

// The address of `url(…)`, bare or between two quotes of a kind; null when its quotes do not pair.
function urlOf(body: string): string | null {
    const inner = body.trim()
    const quote = inner[0]
    const quoted = (quote === '"' || quote === "'") && inner.length > 1 && inner.endsWith(quote)
    const url = quoted ? inner.slice(1, -1) : inner
    return /['"]/.test(url) ? null : url.trim()
}

// The public address of the files Rerun keeps for its organizations, the only place a sheet may point to.
export function storageUrlCheck(supabaseUrl: string | undefined): (url: string) => boolean {
    if (!supabaseUrl) return onlyData
    const prefix = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/`
    return url => isDataUrl(url) || (url.startsWith(prefix) && !url.slice(prefix.length).includes('..'))
}
