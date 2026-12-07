import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Every app imports `dist/`, never `src/`: a schema changed without `pnpm build:contracts` is typechecked
// and tested against its old self. This holds each built entry to its source.
type Exports = Record<string, unknown>

const ENTRIES: Record<string, { source: () => Promise<Exports>; built: () => Promise<Exports> }> = {
    index: { source: () => import('./index.js'), built: () => import('../dist/index.js') },
    browser: { source: () => import('./browser.js'), built: () => import('../dist/browser.js') },
    display: { source: () => import('./display.js'), built: () => import('../dist/display.js') },
}

// The name and kind of every export, and the fields of every zod object, so a schema that gained or
// lost a field shows up too.
function shapeOf(exports: Exports): Record<string, string> {
    return Object.fromEntries(
        Object.entries(exports).map(([name, value]) => {
            const shape = (value as { shape?: unknown } | null)?.shape
            const fields = shape && typeof shape === 'object' ? `{${Object.keys(shape).sort().join(',')}}` : ''
            return [name, `${typeof value}${fields}`]
        }),
    )
}

describe('the built dist/ of @rerun/contracts', () => {
    it.each(Object.keys(ENTRIES))('exports what src/%s.ts exports (run `pnpm build:contracts` when this fails)', async entry => {
        expect(existsSync(new URL(`../dist/${entry}.js`, import.meta.url)), `dist/${entry}.js is missing: run pnpm build:contracts`).toBe(true)
        const { source, built } = ENTRIES[entry]!
        expect(shapeOf(await built())).toEqual(shapeOf(await source()))
    })
})
