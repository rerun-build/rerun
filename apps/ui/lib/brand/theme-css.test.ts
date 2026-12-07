import { readFileSync } from 'node:fs'
import path from 'node:path'
import { EMPTY_THEME, THEME_VARIABLES, isThemeValue, organizationThemeSchema, themeWarnings, type OrganizationTheme } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { sanitizeThemeCss, storageUrlCheck, themeCss } from './theme-css'

const REPO = path.resolve(import.meta.dirname, '../../../..')
const SHEETS = ['packages/ui/src/theme.css', 'apps/ui/app/globals.css'].map(file => readFileSync(path.join(REPO, file), 'utf8')).join('\n')
const STORAGE = 'https://db.example.test'
const allowedUrl = storageUrlCheck(STORAGE)
const theme = (patch: Partial<OrganizationTheme>): OrganizationTheme => ({ ...EMPTY_THEME, ...patch })

describe('the theme registry', () => {
    it.each(THEME_VARIABLES.map(({ name }) => name))('--%s is still declared by the app', name => {
        expect(SHEETS).toMatch(new RegExp(`^\\s*--${name}\\s*:`, 'm'))
    })
})

describe('isThemeValue', () => {
    it.each([
        ['background', '#fff'],
        ['background', 'oklch(0.98 0.01 90)'],
        ['border', 'oklch(1 0 0 / 10%)'],
        ['primary', 'color-mix(in oklab, var(--brand) 80%, white)'],
        ['radius', '0.75rem'],
        ['radius', '0'],
        ['relief-solid', 'inset 0 1px 0 rgb(255 255 255 / 0.2), 0 1px 2px rgb(0 0 0 / 0.3)'],
    ])('takes --%s: %s', (name, value) => expect(isThemeValue(name, value)).toBe(true))

    it.each([
        ['background', 'red; } body { display: none'],
        ['background', 'url(https://evil.test/x.png)'],
        ['background', 'var(--x)} @import "x"'],
        ['radius', '12'],
        ['radius', 'calc(1rem + 1px)'],
        ['relief-solid', 'image(https://evil.test)'],
        ['not-a-variable', '#fff'],
        ['background', ''],
    ])('refuses --%s: %s', (name, value) => expect(isThemeValue(name, value)).toBe(false))
})

describe('organizationThemeSchema', () => {
    it('refuses a value that would break out of the sheet', () => {
        expect(organizationThemeSchema.safeParse({ light: { background: '#fff;}*{display:none' } }).success).toBe(false)
    })

    it('refuses a font family with quotes', () => {
        expect(organizationThemeSchema.safeParse({ fonts: { text: { source: 'google', family: 'Inter"; }' } } }).success).toBe(false)
    })

    it('fills what is not sent', () => {
        expect(organizationThemeSchema.parse({})).toEqual(EMPTY_THEME)
    })
})

describe('sanitizeThemeCss', () => {
    it('drops @import, whatever its form', () => {
        expect(sanitizeThemeCss('@import url(https://evil.test/a.css);\n@IMPORT "b.css";.a{color:red}')).toBe('.a{color:red}')
    })

    it('drops a url() to another site and keeps Rerun’s storage and inline images', () => {
        const css = `.a{background:url("https://evil.test/x.png")}.b{background:url(${STORAGE}/storage/v1/object/public/organization-fonts/o/x.woff2)}.c{background:url(data:image/png;base64,AAAA)}`
        expect(sanitizeThemeCss(css, allowedUrl)).toBe(`.a{background:none}.b{background:url(${STORAGE}/storage/v1/object/public/organization-fonts/o/x.woff2)}.c{background:url(data:image/png;base64,AAAA)}`)
    })

    it('sees through CSS escapes and comments', () => {
        expect(sanitizeThemeCss('.a{background:u\\72l(https://evil.test/x.png)}')).toBe('.a{background:none}')
        expect(sanitizeThemeCss('@im/**/port "x.css";.a{}')).not.toContain('import')
    })

    it.each([
        ['.a{background:u\\rl(https://evil.test/x.png)}', '.a{background:none}'],
        ['input[value^="a"]{background:ur\\l(//evil.test/a)}', 'input[value^="a"]{background:none}'],
        ['.a{background:i\\mage-set("https://evil.test/x.png" 1x)}', '.a{background:invalid("https://evil.test/x.png" 1x)}'],
        ['@\\import "https://evil.test/a.css";.a{}', '.a{}'],
    ])('sees through a plain escape: %s', (css, served) => {
        expect(sanitizeThemeCss(css)).toBe(served)
    })

    it('keeps an escape that spells no letter, and one past the last code point', () => {
        expect(sanitizeThemeCss('.md\\:flex{content:"\\""}.c{width:\\110000}')).toBe('.md\\:flex{content:"\\""}.c{width:\\110000}')
    })

    it('drops image-set() and anything that could close a <style>', () => {
        const css = sanitizeThemeCss('.a{background:image-set("https://evil.test/x.png" 1x)}</style><script>')
        expect(css).not.toContain('image-set(')
        expect(css).not.toContain('<')
    })

    it('refuses a storage path that climbs out of it', () => {
        expect(sanitizeThemeCss(`.a{background:url(${STORAGE}/storage/v1/object/public/../../x)}`, allowedUrl)).toBe('.a{background:none}')
    })
})

describe('themeCss', () => {
    it('writes each side, Tailwind’s copy of the brand and the CSS last', () => {
        const css = themeCss(theme({ light: { brand: '#0a7d5a', radius: '1rem' }, dark: { background: '#000' }, css: '.x{color:red}' }))
        expect(css).toBe('html:root:not(.dark),html .light{--brand:#0a7d5a;--radius:1rem;--color-brand:#0a7d5a;--brand-glow:#0a7d5a}html:root.dark,html .dark{--background:#000}.x{color:red}')
    })

    it('sets what the single color derives too: the brand mark and the composer tokens', () => {
        const css = themeCss(theme({ dark: { 'brand-text': '#7cf0c4', 'bubble-ink': '#ffffff' } }))
        expect(css).toContain('html:root.dark,html .dark{--brand-text:#7cf0c4;--bubble-ink:#ffffff;--brand-mark:#7cf0c4;--bubble-token:#ffffff}')
    })

    it('leaves out a value that does not check', () => {
        expect(themeCss(theme({ light: { background: 'red}body{display:none' } }))).toBe('html:root:not(.dark),html .light{}html:root.dark,html .dark{}')
    })

    it('serves a font from Rerun’s storage and keeps the app’s own after it', () => {
        const face = { url: `${STORAGE}/storage/v1/object/public/organization-fonts/o/a.woff2`, weight: '400', style: 'normal' as const }
        const css = themeCss(theme({ fonts: { text: { source: 'google', family: 'Fraunces', faces: [face] }, heading: { source: 'google', family: 'Lora', faces: [{ ...face, url: 'https://fonts.gstatic.com/x.woff2' }] } } }), { allowedUrl })
        expect(css).toContain(`@font-face{font-family:"Fraunces";src:url("${face.url}") format("woff2");font-weight:400;font-style:normal;font-display:swap}`)
        expect(css).not.toContain('gstatic')
        expect(css).toContain('html:root{--font-inter:"Fraunces"')
        expect(css).toContain('--font-heading:"Lora",var(--font-noto-arabic,"Noto Sans Arabic")')
        expect(css).toContain('.font-heading{font-family:var(--font-heading)}')
    })

    it('writes every weight of a variable font, which shares one file', () => {
        const url = `${STORAGE}/storage/v1/object/public/organization-fonts/o/inter.woff2`
        const faces = ['400', '500', '600', '700'].map(weight => ({ url, weight, style: 'normal' as const }))
        const css = themeCss(theme({ fonts: { text: { source: 'google', family: 'Inter', faces }, heading: { source: 'google', family: 'Inter', faces } } }), { allowedUrl })
        expect(css.match(/@font-face/g)).toHaveLength(4)
        expect(css).toContain('font-weight:700')
    })
})

describe('themeWarnings', () => {
    it('points out white on white without changing it', () => {
        expect(themeWarnings({ foreground: '#ffffff', background: '#ffffff' })).toEqual([{ kind: 'contrast', variable: 'foreground', on: 'background', ratio: 1, least: 4.5 }])
    })

    it('points out a brand that reads as a status', () => {
        expect(themeWarnings({ brand: '#e5484d', destructive: '#e5484d' })).toContainEqual({ kind: 'status', variable: 'brand', status: 'destructive' })
    })
})
