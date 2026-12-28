import { describe, expect, it } from 'vitest'

import { readShadcnTheme, readThemeJson } from './theme-transfer'

const SHADCN = `:root {
  --radius: 0.65rem;
  --background: oklch(1 0 0);
  --primary: oklch(0.21 0.006 285.885);
  --chart-1: oklch(0.646 0.222 41.116);
}

.dark {
  --background: oklch(0.141 0.005 285.823);
}`

describe('readShadcnTheme', () => {
    it('takes the variables the app knows from :root and .dark', () => {
        expect(readShadcnTheme(SHADCN)).toEqual({
            light: { radius: '0.65rem', background: 'oklch(1 0 0)', primary: 'oklch(0.21 0.006 285.885)' },
            dark: { background: 'oklch(0.141 0.005 285.823)' },
        })
    })

    it('reads a value whatever the spaces around its colon, in linear time', () => {
        expect(readShadcnTheme(':root { --radius :   0.5rem ; --background:#fff; }')).toEqual({ light: { radius: '0.5rem', background: '#fff' }, dark: {} })
        const started = performance.now()
        readShadcnTheme(`:root { --radius:${' '.repeat(60_000)}x }`)
        expect(performance.now() - started).toBeLessThan(250)
    })

    it('finds nothing in text that has neither block', () => {
        expect(readShadcnTheme('body { color: red }')).toBeNull()
    })
})

describe('readThemeJson', () => {
    it('keeps what the app knows of an exported theme', () => {
        expect(readThemeJson(JSON.stringify({ light: { background: '#fff', unknown: '#000' }, dark: { border: 3 }, fonts: {}, css: '.a{}' }))).toEqual({ light: { background: '#fff' }, dark: {}, fonts: {}, css: '.a{}' })
    })

    it('is null for text that is not JSON, or JSON that is not a theme', () => {
        expect(readThemeJson('not json')).toBeNull()
        expect(readThemeJson('42')).toBeNull()
        expect(readThemeJson('[]')).toBeNull()
    })

    it('leaves out a font that does not read and keeps the others', () => {
        const fonts = { text: { source: 'google', family: 'Fraunces' }, heading: { source: 'google', family: 'Bad"Name' }, code: { family: 'No source' } }
        expect(readThemeJson(JSON.stringify({ fonts }))?.fonts).toEqual({ text: { source: 'google', family: 'Fraunces' } })
    })
})
